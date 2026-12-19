import calendar
from collections import defaultdict
from datetime import date, datetime, timezone
from threading import Lock
from typing import Any

import numpy as np
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.metrics.pairwise import cosine_similarity
from sklearn.naive_bayes import MultinomialNB
from sqlalchemy.orm import Session, joinedload

from app.models.ai_assistant import AiLearningFeedback
from app.models.category import Category
from app.models.finance_plus import Budget, SavingsGoal
from app.models.transaction import Transaction
from app.schemas.ai import AiInsightItem, AiInsightsResponse
from app.services.ai.finance_intelligence import fmt_money, month_bounds, shift_months
from app.services.voice_parser import VoiceParserService

_INSIGHTS_LOCK = Lock()
_INSIGHTS_CACHE: dict[tuple[str, int], tuple[float, AiInsightsResponse]] = {}
_CACHE_TTL_SECONDS = 45.0


class MlIntelligenceService:
    """User-isolated ML & statistical intelligence (classification, forecasting, anomaly, recurring)."""

    @staticmethod
    def invalidate_cache(user_id: str) -> None:
        with _INSIGHTS_LOCK:
            keys = [k for k in _INSIGHTS_CACHE if k[0] == user_id]
            for k in keys:
                del _INSIGHTS_CACHE[k]

    @staticmethod
    def predict_category(
        db: Session,
        user_id: str,
        description: str,
        transaction_type: str = "EXPENSE",
        user_categories: list[Category] | None = None,
    ) -> dict[str, Any]:
        """Predict category using per-user learning feedback + TF-IDF Naive Bayes + VoiceParser fallback."""
        clean_desc = (description or "").strip()
        cats = user_categories or db.query(Category).filter(Category.user_id == user_id).all()
        matching_cats = [c for c in cats if c.type == transaction_type] or cats
        cat_by_lower = {c.name.strip().lower(): c for c in matching_cats}

        # 1. Check user's explicit learning feedback first (highest personalization)
        feedbacks = (
            db.query(AiLearningFeedback)
            .filter(
                AiLearningFeedback.user_id == user_id,
                AiLearningFeedback.transaction_type == transaction_type,
                AiLearningFeedback.confirmed == True,  # noqa: E712
            )
            .order_by(AiLearningFeedback.created_at.desc())
            .limit(200)
            .all()
        )
        desc_lower = clean_desc.lower()
        for fb in feedbacks:
            fb_text = fb.input_text.strip().lower()
            if fb_text == desc_lower or (len(fb_text) >= 4 and (fb_text in desc_lower or desc_lower in fb_text)):
                target_cat = cat_by_lower.get(fb.corrected_category.strip().lower())
                return {
                    "category_name": target_cat.name if target_cat else fb.corrected_category,
                    "category_id": target_cat.id if target_cat else None,
                    "confidence": 0.96,
                    "source": "USER_FEEDBACK_MEMORY",
                }

        # 2. Train lightweight per-user TF-IDF classifier from user's historical transactions + feedback
        tx_rows = (
            db.query(Transaction)
            .options(joinedload(Transaction.category))
            .filter(Transaction.user_id == user_id, Transaction.transaction_type == transaction_type)
            .order_by(Transaction.transaction_date.desc())
            .limit(350)
            .all()
        )

        samples_x: list[str] = []
        samples_y: list[str] = []
        for tx in tx_rows:
            if tx.title and tx.category:
                samples_x.append(f"{tx.title} {tx.notes or ''}".strip().lower())
                samples_y.append(tx.category.name)
        for fb in feedbacks:
            # Weight user corrections 2x so explicit corrections overtake older habits quickly
            samples_x.extend([fb.input_text.lower(), fb.input_text.lower()])
            samples_y.extend([fb.corrected_category, fb.corrected_category])

        if len(samples_x) >= 4 and len(set(samples_y)) >= 2 and clean_desc:
            try:
                vectorizer = TfidfVectorizer(ngram_range=(1, 2), min_df=1)
                x_vec = vectorizer.fit_transform(samples_x)
                clf = MultinomialNB(alpha=0.5)
                clf.fit(x_vec, samples_y)

                q_vec = vectorizer.transform([desc_lower])
                probs = clf.predict_proba(q_vec)[0]
                best_idx = int(np.argmax(probs))
                best_prob = float(probs[best_idx])
                best_label = str(clf.classes_[best_idx])

                # Also verify cosine similarity so unrelated strings don't over-fire
                sims = cosine_similarity(q_vec, x_vec)[0]
                max_sim = float(np.max(sims)) if len(sims) else 0.0
                if max_sim >= 0.22 or best_prob >= 0.55:
                    target_cat = cat_by_lower.get(best_label.lower())
                    return {
                        "category_name": target_cat.name if target_cat else best_label,
                        "category_id": target_cat.id if target_cat else None,
                        "confidence": round(min(0.95, max(best_prob, max_sim)), 2),
                        "source": "USER_ML_CLASSIFIER",
                    }
            except Exception:
                pass

        # 3. Rule-based multilingual VoiceParser fallback
        parsed = VoiceParserService.parse_segment(clean_desc or "Expense")
        rule_cat = parsed["category_name"] if parsed else ("Other Income" if transaction_type == "INCOME" else "Other")
        target_cat = cat_by_lower.get(rule_cat.lower())
        if not target_cat:
            fallback_name = "Other Income" if transaction_type == "INCOME" else "Other"
            target_cat = cat_by_lower.get(fallback_name.lower()) or (matching_cats[0] if matching_cats else None)
        return {
            "category_name": target_cat.name if target_cat else rule_cat,
            "category_id": target_cat.id if target_cat else None,
            "confidence": parsed["confidence"] if parsed else 0.65,
            "source": "MULTILINGUAL_RULES",
        }

    @staticmethod
    def forecast_monthly_spending(
        db: Session, user_id: str, ref_date: date | None = None
    ) -> dict[str, Any]:
        """Predict end-of-month expenses using run-rate + linear trend (always an estimate)."""
        today = ref_date or date.today()
        days_in_month = calendar.monthrange(today.year, today.month)[1]
        elapsed_days = max(1, today.day)

        s_cur, e_cur = month_bounds(today.year, today.month)
        hist_start_y, hist_start_m = shift_months(today, -6)
        s_hist, _ = month_bounds(hist_start_y, hist_start_m)

        txs = (
            db.query(Transaction)
            .filter(
                Transaction.user_id == user_id,
                Transaction.transaction_type == "EXPENSE",
                Transaction.transaction_date >= s_hist,
                Transaction.transaction_date <= e_cur,
            )
            .all()
        )

        month_totals: dict[tuple[int, int], float] = defaultdict(float)
        cur_month_spent = 0.0
        for tx in txs:
            key = (tx.transaction_date.year, tx.transaction_date.month)
            amt = float(tx.amount)
            month_totals[key] += amt
            if key == (today.year, today.month):
                cur_month_spent += amt

        cur_month_spent = round(cur_month_spent, 2)
        daily_rate = cur_month_spent / elapsed_days
        run_rate_est = daily_rate * days_in_month

        past_months = [
            month_totals[shift_months(today, -k)]
            for k in range(6, 0, -1)
            if month_totals[shift_months(today, -k)] > 0
        ]

        hist_forecast = None
        if len(past_months) >= 2:
            arr = np.array(past_months, dtype=float)
            x = np.arange(len(arr), dtype=float)
            slope, intercept = np.polyfit(x, arr, 1)
            hist_forecast = max(cur_month_spent, float(intercept + slope * len(arr)))
        elif len(past_months) == 1:
            hist_forecast = max(cur_month_spent, past_months[0])

        if hist_forecast is not None and elapsed_days < 20:
            # Early in month: blend run-rate with historical regression weight
            alpha = min(0.8, elapsed_days / 25.0)
            predicted = alpha * run_rate_est + (1.0 - alpha) * hist_forecast
        else:
            predicted = run_rate_est

        predicted = round(max(cur_month_spent, predicted), 2)
        return {
            "is_estimate": True,
            "current_month_spent": cur_month_spent,
            "predicted_month_spend": predicted,
            "daily_average": round(daily_rate, 2),
            "historical_months_used": len(past_months),
            "days_elapsed": elapsed_days,
            "days_in_month": days_in_month,
        }

    @classmethod
    def forecast_next_month(
        cls, db: Session, user_id: str, ref_date: date | None = None
    ) -> dict[str, Any]:
        """Predict next month's total expenses using historical monthly linear trend + recurring baseline."""
        today = ref_date or date.today()
        cur_fc = cls.forecast_monthly_spending(db, user_id, today)
        ny, nm = shift_months(today, 1)
        next_label = f"{calendar.month_name[nm]} {ny}"

        hist_start_y, hist_start_m = shift_months(today, -6)
        s_hist, _ = month_bounds(hist_start_y, hist_start_m)
        _, e_cur = month_bounds(today.year, today.month)
        txs = (
            db.query(Transaction)
            .filter(
                Transaction.user_id == user_id,
                Transaction.transaction_type == "EXPENSE",
                Transaction.transaction_date >= s_hist,
                Transaction.transaction_date <= e_cur,
            )
            .all()
        )
        month_totals: dict[tuple[int, int], float] = defaultdict(float)
        for tx in txs:
            month_totals[(tx.transaction_date.year, tx.transaction_date.month)] += float(tx.amount)

        series = [
            month_totals[shift_months(today, -k)]
            for k in range(5, 0, -1)
            if month_totals[shift_months(today, -k)] > 0
        ]
        series.append(cur_fc["predicted_month_spend"])

        non_zero = [v for v in series if v > 0]
        if len(non_zero) >= 2:
            arr = np.array(non_zero, dtype=float)
            x = np.arange(len(arr), dtype=float)
            slope, intercept = np.polyfit(x, arr, 1)
            raw_pred = float(intercept + slope * len(arr))
            # Clamp extreme linear extrapolations to realistic bounds around historical mean
            avg = float(np.mean(arr))
            predicted = round(max(avg * 0.65, min(avg * 1.45, raw_pred)), 2)
        elif len(non_zero) == 1:
            predicted = round(non_zero[0], 2)
            avg = non_zero[0]
        else:
            predicted = 0.0
            avg = 0.0

        rec = cls.detect_recurring_expenses(db, user_id, today)
        rec_baseline = round(sum(r["average_amount"] for r in rec), 2)
        predicted = round(max(predicted, rec_baseline), 2)

        return {
            "is_estimate": True,
            "next_month_label": next_label,
            "predicted_next_month_spend": predicted,
            "historical_avg": round(avg, 2),
            "recurring_baseline": rec_baseline,
            "months_analyzed": len(non_zero),
        }

    @staticmethod
    def detect_recurring_expenses(db: Session, user_id: str, ref_date: date | None = None) -> list[dict[str, Any]]:
        """Identify expenses repeating across >= 2 distinct months with similar title & amount."""
        today = ref_date or date.today()
        s_y, s_m = shift_months(today, -6)
        s_hist, _ = month_bounds(s_y, s_m)

        txs = (
            db.query(Transaction)
            .options(joinedload(Transaction.category))
            .filter(
                Transaction.user_id == user_id,
                Transaction.transaction_type == "EXPENSE",
                Transaction.transaction_date >= s_hist,
                Transaction.transaction_date <= today,
            )
            .all()
        )

        groups: dict[tuple[str, str], list[Transaction]] = defaultdict(list)
        for tx in txs:
            norm_title = " ".join((tx.title or "").lower().split())[:40]
            cat_name = tx.category.name if tx.category else "Other"
            groups[(norm_title, cat_name)].append(tx)

        recurring: list[dict[str, Any]] = []
        for (norm_title, cat_name), items in groups.items():
            distinct_months = {(t.transaction_date.year, t.transaction_date.month) for t in items}
            if len(distinct_months) < 2:
                continue
            amounts = np.array([float(t.amount) for t in items], dtype=float)
            mean_amt = float(np.mean(amounts))
            std_amt = float(np.std(amounts))
            # Check price consistency (CV <= 0.25) or rent/bills/recharge category
            cv = (std_amt / mean_amt) if mean_amt > 0 else 1.0
            if cv <= 0.25 or cat_name in ("Rent", "Internet", "Mobile Recharge", "Electricity", "Bills"):
                avg_day = int(round(float(np.mean([t.transaction_date.day for t in items]))))
                recurring.append({
                    "title": items[0].title,
                    "category_name": cat_name,
                    "average_amount": round(mean_amt, 2),
                    "occurrences": len(distinct_months),
                    "typical_day": min(28, max(1, avg_day)),
                })

        recurring.sort(key=lambda r: r["average_amount"], reverse=True)
        return recurring[:10]

    @staticmethod
    def detect_unusual_patterns(
        db: Session, user_id: str, ref_date: date | None = None
    ) -> list[dict[str, Any]]:
        """Detect unusual category spikes vs historical monthly mean + Z-score."""
        today = ref_date or date.today()
        s_y, s_m = shift_months(today, -6)
        s_hist, _ = month_bounds(s_y, s_m)
        _, e_cur = month_bounds(today.year, today.month)

        txs = (
            db.query(Transaction)
            .options(joinedload(Transaction.category))
            .filter(
                Transaction.user_id == user_id,
                Transaction.transaction_type == "EXPENSE",
                Transaction.transaction_date >= s_hist,
                Transaction.transaction_date <= e_cur,
            )
            .all()
        )

        cur_key = (today.year, today.month)
        cat_month_map: dict[str, dict[tuple[int, int], float]] = defaultdict(lambda: defaultdict(float))
        for tx in txs:
            c_name = tx.category.name if tx.category else "Other"
            m_key = (tx.transaction_date.year, tx.transaction_date.month)
            cat_month_map[c_name][m_key] += float(tx.amount)

        anomalies: list[dict[str, Any]] = []
        for c_name, monthly_vals in cat_month_map.items():
            cur_val = monthly_vals.get(cur_key, 0.0)
            if cur_val <= 0:
                continue
            hist_vals = [v for k, v in monthly_vals.items() if k != cur_key and v > 0]
            if not hist_vals:
                continue
            arr = np.array(hist_vals, dtype=float)
            mean_val = float(np.mean(arr))
            std_val = float(np.std(arr))
            pct_above = ((cur_val - mean_val) / mean_val) * 100.0 if mean_val > 0 else 0.0
            z_score = (cur_val - mean_val) / std_val if std_val > 1e-6 else (2.5 if pct_above >= 40 else 0.0)

            if pct_above >= 30.0 or z_score >= 1.6:
                anomalies.append({
                    "category_name": c_name,
                    "current_amount": round(cur_val, 2),
                    "historical_avg": round(mean_val, 2),
                    "pct_above_avg": round(pct_above, 1),
                    "z_score": round(z_score, 2),
                })

        anomalies.sort(key=lambda a: a["pct_above_avg"], reverse=True)
        return anomalies[:5]

    @classmethod
    def build_proactive_insights(
        cls, db: Session, user_id: str, sym: str = "₹"
    ) -> AiInsightsResponse:
        """Build cached proactive insights (forecast, savings coach, anomalies, recurring, budgets, goals)."""
        tx_count = db.query(Transaction).filter(Transaction.user_id == user_id).count()
        cache_key = (user_id, tx_count)
        now_mono = datetime.now(timezone.utc).timestamp()

        with _INSIGHTS_LOCK:
            cached = _INSIGHTS_CACHE.get(cache_key)
            if cached and (now_mono - cached[0]) <= _CACHE_TTL_SECONDS:
                return cached[1]

        today = date.today()
        s_cur, e_cur = month_bounds(today.year, today.month)
        cur_txs = (
            db.query(Transaction)
            .filter(
                Transaction.user_id == user_id,
                Transaction.transaction_date >= s_cur,
                Transaction.transaction_date <= e_cur,
            )
            .all()
        )
        cur_exp = round(sum(float(t.amount) for t in cur_txs if t.transaction_type == "EXPENSE"), 2)
        cur_inc = round(sum(float(t.amount) for t in cur_txs if t.transaction_type == "INCOME"), 2)
        cur_sav = round(cur_inc - cur_exp, 2)

        forecast = cls.forecast_monthly_spending(db, user_id, today)
        anomalies = cls.detect_unusual_patterns(db, user_id, today)
        recurring = cls.detect_recurring_expenses(db, user_id, today)
        learned_count = (
            db.query(AiLearningFeedback).filter(AiLearningFeedback.user_id == user_id).count()
        )

        insights: list[AiInsightItem] = []

        # 1. End-of-month estimate
        insights.append(
            AiInsightItem(
                id="forecast_month",
                title="Estimated End-of-Month Spend",
                description=(
                    f"Based on your current spending ({fmt_money(cur_exp, sym)} so far), "
                    f"your {calendar.month_name[today.month]} expenses are estimated to reach "
                    f"{fmt_money(forecast['predicted_month_spend'], sym)}."
                ),
                category="FORECAST",
                severity="info",
                metric=fmt_money(forecast["predicted_month_spend"], sym),
                is_estimate=True,
            )
        )

        # 2. Unusual spending / Smart Savings Coach
        for idx, anom in enumerate(anomalies[:2]):
            suggest_cut = round(max(500.0, (anom["current_amount"] - anom["historical_avg"]) * 0.5), -2)
            insights.append(
                AiInsightItem(
                    id=f"anomaly_{idx}",
                    title=f"Higher {anom['category_name']} Spending",
                    description=(
                        f"You spent {anom['pct_above_avg']:.0f}% more on {anom['category_name']} "
                        f"({fmt_money(anom['current_amount'], sym)} vs normal avg {fmt_money(anom['historical_avg'], sym)}). "
                        f"Trimming {fmt_money(suggest_cut, sym)} would directly boost your savings."
                    ),
                    category="ANOMALY",
                    severity="warning",
                    metric=f"+{anom['pct_above_avg']:.0f}%",
                    is_estimate=False,
                )
            )

        # 3. Budget alerts
        budgets = (
            db.query(Budget)
            .options(joinedload(Budget.category))
            .filter(Budget.user_id == user_id, Budget.month == today.month, Budget.year == today.year)
            .all()
        )
        for b in budgets:
            limit_v = float(b.limit_amount)
            if limit_v <= 0:
                continue
            spent = cur_exp if b.is_overall else sum(
                float(t.amount) for t in cur_txs if t.transaction_type == "EXPENSE" and t.category_id == b.category_id
            )
            pct = (spent / limit_v) * 100.0
            if pct >= 80.0:
                b_name = "Overall Budget" if b.is_overall else (b.category.name if b.category else "Budget")
                insights.append(
                    AiInsightItem(
                        id=f"budget_{b.id}",
                        title=f"{b_name} at {pct:.0f}%",
                        description=f"Spent {fmt_money(spent, sym)} out of your {fmt_money(limit_v, sym)} limit this month.",
                        category="BUDGET",
                        severity="warning",
                        metric=f"{pct:.0f}%",
                        is_estimate=False,
                    )
                )

        # 4. Recurring summary
        if recurring:
            rec_total = round(sum(r["average_amount"] for r in recurring), 2)
            top_names = ", ".join(r["title"] for r in recurring[:3])
            insights.append(
                AiInsightItem(
                    id="recurring_summary",
                    title=f"{len(recurring)} Recurring Expenses Detected",
                    description=f"Regular bills like {top_names} average around {fmt_money(rec_total, sym)}/month.",
                    category="RECURRING",
                    severity="info",
                    metric=fmt_money(rec_total, sym),
                    is_estimate=True,
                )
            )

        # 5. Savings coaching or goal summary
        goals = (
            db.query(SavingsGoal)
            .filter(SavingsGoal.user_id == user_id, SavingsGoal.status == "ACTIVE")
            .all()
        )
        if goals:
            top_goal = goals[0]
            rem = max(0.0, float(top_goal.target_amount) - float(top_goal.current_amount))
            insights.append(
                AiInsightItem(
                    id=f"goal_{top_goal.id}",
                    title=f"Goal: {top_goal.name}",
                    description=(
                        f"{fmt_money(float(top_goal.current_amount), sym)} saved of "
                        f"{fmt_money(float(top_goal.target_amount), sym)} ({fmt_money(rem, sym)} remaining)."
                    ),
                    category="GOAL",
                    severity="positive",
                    metric=f"{min(100, int((float(top_goal.current_amount) / float(top_goal.target_amount)) * 100))}%",
                    is_estimate=False,
                )
            )
        elif cur_inc > 0:
            rate = round((cur_sav / cur_inc) * 100, 1)
            insights.append(
                AiInsightItem(
                    id="savings_rate",
                    title="Monthly Savings Snapshot",
                    description=(
                        f"You have saved {fmt_money(cur_sav, sym)} ({rate}% of income) so far in {calendar.month_name[today.month]}."
                    ),
                    category="SAVINGS",
                    severity="positive" if cur_sav > 0 else "warning",
                    metric=f"{rate}%",
                    is_estimate=False,
                )
            )

        res = AiInsightsResponse(
            generated_at=datetime.now(timezone.utc),
            predicted_month_spend=forecast["predicted_month_spend"],
            current_month_spend=cur_exp,
            current_month_income=cur_inc,
            current_month_savings=cur_sav,
            insights=insights,
            recurring_patterns=recurring,
            learned_categories_count=learned_count,
        )
        with _INSIGHTS_LOCK:
            _INSIGHTS_CACHE[cache_key] = (now_mono, res)
        return res
