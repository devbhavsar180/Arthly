import calendar
import re
from collections import defaultdict
from datetime import date, timedelta
from decimal import Decimal
from typing import Any

from sqlalchemy.orm import Session, joinedload

from app.models.finance_plus import Budget, SavingsGoal
from app.models.transaction import Transaction
from app.schemas.ai import AiChartDatum, AiChartPayload, AiSummaryCard, AiTablePayload

MONTH_ALIASES: dict[str, int] = {
    "january": 1, "jan": 1, "જાન્યુઆરી": 1, "जनवरी": 1,
    "february": 2, "feb": 2, "ફેબ્રુઆરી": 2, "फरवरी": 2,
    "march": 3, "mar": 3, "માર્ચ": 3, "मार्च": 3,
    "april": 4, "apr": 4, "એપ્રિલ": 4, "अप्रैल": 4,
    "may": 5, "મે": 5, "मई": 5,
    "june": 6, "jun": 6, "જૂન": 6, "जून": 6,
    "july": 7, "jul": 7, "જુલાઈ": 7, "जुलाई": 7,
    "august": 8, "aug": 8, "ઓગસ્ટ": 8, "अगस्त": 8,
    "september": 9, "sep": 9, "sept": 9, "સપ્ટેમ્બર": 9, "सितंबर": 9,
    "october": 10, "oct": 10, "ઓક્ટોબર": 10, "अक्टूबर": 10,
    "november": 11, "nov": 11, "નવેમ્બર": 11, "नवंबर": 11,
    "december": 12, "dec": 12, "ડિસેમ્બર": 12, "दिसंबर": 12,
}


def fmt_money(val: float, sym: str = "₹") -> str:
    rounded = round(float(val), 2)
    if rounded.is_integer():
        return f"{sym}{int(rounded):,}"
    return f"{sym}{rounded:,.2f}"


def month_bounds(year: int, month: int) -> tuple[date, date]:
    return date(year, month, 1), date(year, month, calendar.monthrange(year, month)[1])


def shift_months(ref: date, delta_months: int) -> tuple[int, int]:
    idx = (ref.year * 12 + (ref.month - 1)) + delta_months
    return idx // 12, (idx % 12) + 1


def extract_months_and_periods(
    text: str, today: date | None = None
) -> list[dict[str, Any]]:
    """Extract ordered date periods from natural language text."""
    now = today or date.today()
    lower = text.lower()

    # Check explicit year mentioned
    year_match = re.search(r"\b(20\d{2})\b", lower)
    explicit_year = int(year_match.group(1)) if year_match else None
    if not explicit_year:
        if any(p in lower for p in ["last year", "previous year", "pichhle saal", "gaya varsh", "ગયા વર્ષે"]):
            explicit_year = now.year - 1
        elif any(p in lower for p in ["this year", "current year", "aa varshe", "is saal", "આ વર્ષે"]):
            explicit_year = now.year

    periods: list[dict[str, Any]] = []

    # Festival windows (e.g., Diwali shopping last year)
    if any(w in lower for w in ["diwali", "deepavali", "દિવાળી", "दिवाली"]):
        yr = explicit_year if explicit_year else (now.year - 1 if "last" in lower else now.year)
        periods.append({
            "start": date(yr, 10, 15),
            "end": date(yr, 11, 20),
            "label": f"Diwali Season {yr}",
            "kind": "festival",
        })
        return periods

    # Rolling windows ("last 6 months", "last 3 months", "past 6 months")
    rolling_m = re.search(r"(?:last|past)\s+(\d{1,2})\s+months?", lower)
    if rolling_m:
        n_months = max(1, min(24, int(rolling_m.group(1))))
        start_y, start_m = shift_months(now, -(n_months - 1))
        s_date, _ = month_bounds(start_y, start_m)
        _, e_date = month_bounds(now.year, now.month)
        periods.append({
            "start": s_date,
            "end": e_date,
            "label": f"Last {n_months} Months",
            "kind": "rolling_months",
            "months": n_months,
        })
        return periods

    # Scan ordered month mentions (supports "January and February")
    found_months: list[tuple[int, int]] = []
    for alias, m_num in MONTH_ALIASES.items():
        if alias.isascii():
            for match in re.finditer(r"\b" + re.escape(alias) + r"\b", lower):
                found_months.append((match.start(), m_num))
        else:
            pos = lower.find(alias)
            if pos >= 0:
                found_months.append((pos, m_num))

    if found_months:
        found_months.sort(key=lambda x: x[0])
        seen_m: set[int] = set()
        for _, m_num in found_months:
            if m_num in seen_m:
                continue
            seen_m.add(m_num)
            yr = explicit_year
            if yr is None:
                yr = now.year if m_num <= now.month else now.year - 1
            s_d, e_d = month_bounds(yr, m_num)
            periods.append({
                "start": s_d,
                "end": e_d,
                "label": f"{calendar.month_name[m_num]} {yr}",
                "kind": "month",
                "month": m_num,
                "year": yr,
            })
        return periods

    # Relative keywords (collect in order of appearance so "compare last month and this month" returns both)
    rel_candidates: list[tuple[int, dict[str, Any]]] = []
    last_m_pats = ["last month", "previous month", "pichhla mahina", "pichhle mahine", "gaya mahine", "gaya mahina", "ગયા મહિને", "ગયા મહિનાના"]
    for pat in last_m_pats:
        idx = lower.find(pat)
        if idx >= 0:
            y, m = shift_months(now, -1)
            s_d, e_d = month_bounds(y, m)
            rel_candidates.append((
                idx,
                {"start": s_d, "end": e_d, "label": f"{calendar.month_name[m]} {y}", "kind": "month", "month": m, "year": y},
            ))
            break

    this_m_pats = ["this month", "current month", "aa mahine", "aa mahina", "is mahine", "આ મહિને", "આ મહિનાના", "આ મહિનો"]
    for pat in this_m_pats:
        idx = lower.find(pat)
        if idx >= 0:
            s_d, e_d = month_bounds(now.year, now.month)
            rel_candidates.append((
                idx,
                {"start": s_d, "end": e_d, "label": f"{calendar.month_name[now.month]} {now.year}", "kind": "month", "month": now.month, "year": now.year},
            ))
            break

    if rel_candidates:
        rel_candidates.sort(key=lambda x: x[0])
        return [item for _, item in rel_candidates]

    if any(w in lower for w in ["yesterday", "ગઈકાલે", "ગઈ કાલે"]):
        y_day = now - timedelta(days=1)
        periods.append({"start": y_day, "end": y_day, "label": "Yesterday", "kind": "day"})
        return periods

    if any(w in lower for w in ["today", "aaje", "aaj", "આજે"]):
        periods.append({"start": now, "end": now, "label": "Today", "kind": "day"})
        return periods

    if explicit_year is not None:
        periods.append({
            "start": date(explicit_year, 1, 1),
            "end": date(explicit_year, 12, 31),
            "label": f"Year {explicit_year}",
            "kind": "year",
            "year": explicit_year,
        })
        return periods

    return periods


class FinanceIntelligenceService:
    """Deterministic financial query & analytics service strictly scoped by user_id."""

    @staticmethod
    def fetch_transactions(
        db: Session,
        user_id: str,
        start_date: date | None = None,
        end_date: date | None = None,
        transaction_type: str | None = None,
        category_keyword: str | None = None,
    ) -> list[Transaction]:
        q = (
            db.query(Transaction)
            .options(joinedload(Transaction.category))
            .filter(Transaction.user_id == user_id)
        )
        if start_date:
            q = q.filter(Transaction.transaction_date >= start_date)
        if end_date:
            q = q.filter(Transaction.transaction_date <= end_date)
        if transaction_type:
            q = q.filter(Transaction.transaction_type == transaction_type)

        rows = q.order_by(Transaction.transaction_date.desc(), Transaction.created_at.desc()).all()
        if category_keyword:
            kw = category_keyword.strip().lower()
            rows = [
                tx for tx in rows
                if (tx.category and kw in tx.category.name.lower()) or kw in (tx.title or "").lower()
            ]
        return rows

    @classmethod
    def get_period_summary(
        cls,
        db: Session,
        user_id: str,
        start_date: date,
        end_date: date,
        label: str,
        sym: str = "₹",
        category_keyword: str | None = None,
    ) -> dict[str, Any]:
        txs = cls.fetch_transactions(
            db, user_id, start_date=start_date, end_date=end_date, category_keyword=category_keyword
        )
        expenses = [tx for tx in txs if tx.transaction_type == "EXPENSE"]
        incomes = [tx for tx in txs if tx.transaction_type == "INCOME"]

        total_expense = round(float(sum((Decimal(tx.amount) for tx in expenses), Decimal("0.00"))), 2)
        total_income = round(float(sum((Decimal(tx.amount) for tx in incomes), Decimal("0.00"))), 2)
        net_savings = round(total_income - total_expense, 2)
        savings_rate = round((net_savings / total_income) * 100, 1) if total_income > 0 else 0.0

        cat_totals: dict[str, dict[str, Any]] = {}
        for tx in expenses:
            c_name = tx.category.name if tx.category else "Other"
            c_color = tx.category.color if tx.category else "#94A3B8"
            if c_name not in cat_totals:
                cat_totals[c_name] = {"name": c_name, "color": c_color, "amount": 0.0, "count": 0}
            cat_totals[c_name]["amount"] += float(tx.amount)
            cat_totals[c_name]["count"] += 1

        breakdown = sorted(cat_totals.values(), key=lambda x: x["amount"], reverse=True)
        for item in breakdown:
            item["amount"] = round(item["amount"], 2)
            item["percentage"] = round((item["amount"] / total_expense) * 100, 1) if total_expense > 0 else 0.0

        highest_tx = max(expenses, key=lambda x: float(x.amount), default=None)

        cards = [
            AiSummaryCard(label=f"{label} Expenses", value=fmt_money(total_expense, sym), subtext=f"{len(expenses)} transactions", tone="negative"),
            AiSummaryCard(label=f"{label} Income", value=fmt_money(total_income, sym), subtext=f"{len(incomes)} entries", tone="positive"),
            AiSummaryCard(
                label="Net Savings",
                value=fmt_money(net_savings, sym),
                subtext=f"{savings_rate}% savings rate" if total_income > 0 else "No income logged",
                tone="positive" if net_savings >= 0 else "warning",
            ),
        ]
        if breakdown:
            cards.append(
                AiSummaryCard(
                    label="Top Category",
                    value=breakdown[0]["name"],
                    subtext=f"{fmt_money(breakdown[0]['amount'], sym)} ({breakdown[0]['percentage']}%)",
                    tone="brand",
                )
            )

        charts: list[AiChartPayload] = []
        if breakdown:
            charts.append(
                AiChartPayload(
                    chart_type="pie",
                    title=f"{label} Expense Breakdown",
                    subtitle="Category share of spending",
                    primary_label="Amount",
                    data=[
                        AiChartDatum(
                            label=item["name"],
                            value=item["amount"],
                            color=item["color"],
                        )
                        for item in breakdown[:7]
                    ],
                )
            )

        table = None
        if breakdown:
            table = AiTablePayload(
                title=f"{label} Category Breakdown",
                headers=["Category", "Spent", "Share", "Txns"],
                rows=[
                    [
                        item["name"],
                        fmt_money(item["amount"], sym),
                        f"{item['percentage']}%",
                        str(item["count"]),
                    ]
                    for item in breakdown[:8]
                ],
            )

        return {
            "label": label,
            "start_date": start_date,
            "end_date": end_date,
            "total_expense": total_expense,
            "total_income": total_income,
            "net_savings": net_savings,
            "savings_rate": savings_rate,
            "expense_count": len(expenses),
            "income_count": len(incomes),
            "breakdown": breakdown,
            "highest_tx": {
                "title": highest_tx.title,
                "amount": float(highest_tx.amount),
                "date": highest_tx.transaction_date.isoformat(),
                "category": highest_tx.category.name if highest_tx.category else "Other",
            } if highest_tx else None,
            "cards": cards,
            "charts": charts,
            "table": table,
        }

    @classmethod
    def compare_periods(
        cls,
        db: Session,
        user_id: str,
        p1: dict[str, Any],
        p2: dict[str, Any],
        sym: str = "₹",
        category_keyword: str | None = None,
    ) -> dict[str, Any]:
        s1 = cls.get_period_summary(
            db, user_id, p1["start"], p1["end"], p1["label"], sym=sym, category_keyword=category_keyword
        )
        s2 = cls.get_period_summary(
            db, user_id, p2["start"], p2["end"], p2["label"], sym=sym, category_keyword=category_keyword
        )

        e1, e2 = s1["total_expense"], s2["total_expense"]
        diff = round(e2 - e1, 2)
        pct_change = round((diff / e1) * 100, 1) if e1 > 0 else (100.0 if e2 > 0 else 0.0)
        direction = "increased" if diff > 0 else ("decreased" if diff < 0 else "unchanged")

        map1 = {b["name"]: b["amount"] for b in s1["breakdown"]}
        map2 = {b["name"]: b["amount"] for b in s2["breakdown"]}
        all_cats = sorted(set(map1.keys()) | set(map2.keys()), key=lambda c: max(map1.get(c, 0), map2.get(c, 0)), reverse=True)

        comp_chart = AiChartPayload(
            chart_type="comparison",
            title=f"{p1['label']} vs {p2['label']}",
            subtitle="Category-wise spending comparison",
            primary_label=p1["label"],
            secondary_label=p2["label"],
            data=[
                AiChartDatum(
                    label=cat,
                    value=round(map1.get(cat, 0.0), 2),
                    secondary_value=round(map2.get(cat, 0.0), 2),
                )
                for cat in all_cats[:6]
            ],
        )

        table_rows = []
        for cat in all_cats[:8]:
            v1 = round(map1.get(cat, 0.0), 2)
            v2 = round(map2.get(cat, 0.0), 2)
            delta = round(v2 - v1, 2)
            sign = "+" if delta > 0 else ""
            table_rows.append([cat, fmt_money(v1, sym), fmt_money(v2, sym), f"{sign}{fmt_money(delta, sym)}"])

        table = AiTablePayload(
            title=f"Category Comparison ({p1['label']} vs {p2['label']})",
            headers=["Category", p1["label"], p2["label"], "Diff"],
            rows=table_rows,
        )

        sign_pct = "+" if diff > 0 else ""
        cards = [
            AiSummaryCard(label=p1["label"], value=fmt_money(e1, sym), subtext="Expenses", tone="neutral"),
            AiSummaryCard(label=p2["label"], value=fmt_money(e2, sym), subtext="Expenses", tone="neutral"),
            AiSummaryCard(
                label="Difference",
                value=f"{'+' if diff > 0 else ''}{fmt_money(diff, sym)}",
                subtext=f"{sign_pct}{pct_change}% ({direction})",
                tone="negative" if diff > 0 else "positive",
            ),
        ]

        return {
            "p1": s1,
            "p2": s2,
            "diff": diff,
            "pct_change": pct_change,
            "direction": direction,
            "cards": cards,
            "charts": [comp_chart] if all_cats else [],
            "table": table if table_rows else None,
        }

    @classmethod
    def get_multi_month_trend(
        cls,
        db: Session,
        user_id: str,
        months: int = 6,
        sym: str = "₹",
        category_keyword: str | None = None,
    ) -> dict[str, Any]:
        today = date.today()
        start_y, start_m = shift_months(today, -(months - 1))
        s_date, _ = month_bounds(start_y, start_m)
        _, e_date = month_bounds(today.year, today.month)

        txs = cls.fetch_transactions(
            db, user_id, start_date=s_date, end_date=e_date, category_keyword=category_keyword
        )

        buckets: dict[tuple[int, int], dict[str, float]] = {}
        for offset in range(-(months - 1), 1):
            y, m = shift_months(today, offset)
            buckets[(y, m)] = {"income": 0.0, "expense": 0.0}

        for tx in txs:
            key = (tx.transaction_date.year, tx.transaction_date.month)
            if key in buckets:
                if tx.transaction_type == "INCOME":
                    buckets[key]["income"] += float(tx.amount)
                else:
                    buckets[key]["expense"] += float(tx.amount)

        points: list[AiChartDatum] = []
        rows: list[list[str]] = []
        total_exp = 0.0
        total_inc = 0.0
        for (y, m), vals in buckets.items():
            lbl = f"{calendar.month_abbr[m]} {str(y)[2:]}"
            inc = round(vals["income"], 2)
            exp = round(vals["expense"], 2)
            sav = round(inc - exp, 2)
            total_exp += exp
            total_inc += inc
            points.append(AiChartDatum(label=lbl, value=exp, secondary_value=inc))
            rows.append([lbl, fmt_money(inc, sym), fmt_money(exp, sym), fmt_money(sav, sym)])

        avg_exp = round(total_exp / max(1, months), 2)
        title_prefix = f"{category_keyword.title()} " if category_keyword else ""

        chart = AiChartPayload(
            chart_type="line" if category_keyword else "bar",
            title=f"{title_prefix}Trend (Last {months} Months)",
            subtitle="Expenses vs Income across recent months",
            primary_label="Expenses",
            secondary_label="Income",
            data=points,
        )

        cards = [
            AiSummaryCard(label=f"{months}M Expenses", value=fmt_money(total_exp, sym), tone="negative"),
            AiSummaryCard(label=f"{months}M Income", value=fmt_money(total_inc, sym), tone="positive"),
            AiSummaryCard(label="Monthly Avg Spend", value=fmt_money(avg_exp, sym), tone="brand"),
        ]

        table = AiTablePayload(
            title=f"Monthly Summary (Last {months} Months)",
            headers=["Month", "Income", "Expenses", "Savings"],
            rows=rows,
        )

        return {
            "total_expense": round(total_exp, 2),
            "total_income": round(total_inc, 2),
            "avg_monthly_expense": avg_exp,
            "cards": cards,
            "charts": [chart],
            "table": table,
        }

    @classmethod
    def get_yearly_report(
        cls,
        db: Session,
        user_id: str,
        year: int,
        sym: str = "₹",
        category_keyword: str | None = None,
    ) -> dict[str, Any]:
        s_date, e_date = date(year, 1, 1), date(year, 12, 31)
        summary = cls.get_period_summary(
            db, user_id, s_date, e_date, f"Year {year}", sym=sym, category_keyword=category_keyword
        )
        txs = cls.fetch_transactions(
            db, user_id, start_date=s_date, end_date=e_date, category_keyword=category_keyword
        )
        monthly = {m: {"income": 0.0, "expense": 0.0} for m in range(1, 13)}
        for tx in txs:
            m = tx.transaction_date.month
            if tx.transaction_type == "INCOME":
                monthly[m]["income"] += float(tx.amount)
            else:
                monthly[m]["expense"] += float(tx.amount)

        trend_chart = AiChartPayload(
            chart_type="bar",
            title=f"{year} Monthly Income vs Expenses",
            subtitle=category_keyword.title() if category_keyword else "Full calendar year",
            primary_label="Expenses",
            secondary_label="Income",
            data=[
                AiChartDatum(
                    label=calendar.month_abbr[m],
                    value=round(monthly[m]["expense"], 2),
                    secondary_value=round(monthly[m]["income"], 2),
                )
                for m in range(1, 13)
            ],
        )

        charts = [trend_chart] + summary["charts"]
        return {**summary, "charts": charts}

    @classmethod
    def get_budget_status(
        cls, db: Session, user_id: str, month: int, year: int, sym: str = "₹"
    ) -> dict[str, Any]:
        budgets = (
            db.query(Budget)
            .options(joinedload(Budget.category))
            .filter(Budget.user_id == user_id, Budget.month == month, Budget.year == year)
            .all()
        )
        s_d, e_d = month_bounds(year, month)
        expenses = cls.fetch_transactions(db, user_id, start_date=s_d, end_date=e_d, transaction_type="EXPENSE")
        total_spent = sum(float(tx.amount) for tx in expenses)
        by_cat: dict[str, float] = defaultdict(float)
        for tx in expenses:
            by_cat[tx.category_id] += float(tx.amount)

        items = []
        for b in budgets:
            limit_val = float(b.limit_amount)
            spent = total_spent if b.is_overall else by_cat.get(b.category_id or "", 0.0)
            pct = round((spent / limit_val) * 100, 1) if limit_val > 0 else 0.0
            items.append({
                "name": "Overall Budget" if b.is_overall else (b.category.name if b.category else "Category"),
                "limit": round(limit_val, 2),
                "spent": round(spent, 2),
                "remaining": round(limit_val - spent, 2),
                "utilization": pct,
                "status": "EXCEEDED" if pct > 100 else ("WARNING" if pct >= 80 else "OK"),
            })

        items.sort(key=lambda x: x["utilization"], reverse=True)
        chart = AiChartPayload(
            chart_type="comparison",
            title=f"Budget vs Spent ({calendar.month_abbr[month]} {year})",
            primary_label="Spent",
            secondary_label="Budget Limit",
            data=[
                AiChartDatum(label=i["name"], value=i["spent"], secondary_value=i["limit"])
                for i in items[:6]
            ],
        ) if items else None

        table = AiTablePayload(
            title=f"Budgets ({calendar.month_abbr[month]} {year})",
            headers=["Budget", "Spent", "Limit", "Used %"],
            rows=[
                [i["name"], fmt_money(i["spent"], sym), fmt_money(i["limit"], sym), f"{i['utilization']}%"]
                for i in items
            ],
        ) if items else None

        return {"items": items, "charts": [chart] if chart else [], "table": table}

    @classmethod
    def plan_savings_goal(
        cls,
        db: Session,
        user_id: str,
        target_amount: float | None = None,
        months: int | None = None,
        sym: str = "₹",
    ) -> dict[str, Any]:
        goals = (
            db.query(SavingsGoal)
            .filter(SavingsGoal.user_id == user_id)
            .order_by(SavingsGoal.target_date.asc())
            .all()
        )
        trend = cls.get_multi_month_trend(db, user_id, months=3, sym=sym)
        avg_income = round(trend["total_income"] / 3.0, 2)
        avg_expense = trend["avg_monthly_expense"]
        avg_savings = round(avg_income - avg_expense, 2)

        today = date.today()
        s_d, e_d = month_bounds(today.year, today.month)
        cur_summary = cls.get_period_summary(db, user_id, s_d, e_d, "This Month", sym=sym)

        if target_amount and target_amount > 0:
            horizon = max(1, min(120, months or 12))
            monthly_req = round(target_amount / horizon, 2)
            weekly_req = round(monthly_req / 4.33, 2)
            shortfall = round(max(0.0, monthly_req - max(0.0, avg_savings)), 2)

            cards = [
                AiSummaryCard(label="Goal Target", value=fmt_money(target_amount, sym), subtext=f"In {horizon} months", tone="brand"),
                AiSummaryCard(label="Required / Month", value=fmt_money(monthly_req, sym), subtext=f"~{fmt_money(weekly_req, sym)}/week", tone="positive"),
                AiSummaryCard(
                    label="Your Avg Savings",
                    value=fmt_money(avg_savings, sym),
                    subtext="Last 3 months average",
                    tone="positive" if avg_savings >= monthly_req else "warning",
                ),
            ]
            top_cut = cur_summary["breakdown"][0] if cur_summary["breakdown"] else None
            return {
                "mode": "plan",
                "target_amount": target_amount,
                "months": horizon,
                "monthly_required": monthly_req,
                "weekly_required": weekly_req,
                "avg_monthly_savings": avg_savings,
                "shortfall": shortfall,
                "top_category": top_cut,
                "cards": cards,
                "goals": goals,
            }

        # Existing goals summary
        cards = [
            AiSummaryCard(label="Active Goals", value=str(sum(1 for g in goals if g.status == "ACTIVE")), tone="brand"),
            AiSummaryCard(label="Avg Monthly Savings", value=fmt_money(avg_savings, sym), tone="positive" if avg_savings > 0 else "warning"),
        ]
        table = AiTablePayload(
            title="Your Savings Goals",
            headers=["Goal", "Saved", "Target", "Progress"],
            rows=[
                [
                    g.name,
                    fmt_money(float(g.current_amount), sym),
                    fmt_money(float(g.target_amount), sym),
                    f"{min(100.0, round((float(g.current_amount) / float(g.target_amount)) * 100, 1))}%",
                ]
                for g in goals[:8]
            ],
        ) if goals else None
        return {"mode": "status", "goals": goals, "avg_monthly_savings": avg_savings, "cards": cards, "table": table}

    @classmethod
    def get_recent_transactions_view(
        cls,
        db: Session,
        user_id: str,
        limit: int = 10,
        category_keyword: str | None = None,
        transaction_type: str | None = None,
        sym: str = "₹",
    ) -> dict[str, Any]:
        rows = cls.fetch_transactions(
            db,
            user_id,
            transaction_type=transaction_type,
            category_keyword=category_keyword,
        )[: max(1, min(25, limit))]
        total_amt = sum((float(t.amount) for t in rows), 0.0)
        cards = [
            AiSummaryCard(label="Transactions Shown", value=str(len(rows)), tone="brand"),
            AiSummaryCard(label="Combined Total", value=fmt_money(total_amt, sym), tone="neutral"),
        ]
        table = (
            AiTablePayload(
                title=f"Recent {category_keyword + ' ' if category_keyword else ''}Transactions ({len(rows)})",
                headers=["Date", "Title", "Category", "Type", "Amount"],
                rows=[
                    [
                        t.transaction_date.isoformat(),
                        t.title[:28],
                        t.category.name if t.category else "Other",
                        t.transaction_type,
                        fmt_money(float(t.amount), sym),
                    ]
                    for t in rows
                ],
            )
            if rows
            else None
        )
        return {"rows": rows, "total_amount": round(total_amt, 2), "cards": cards, "table": table}

    @classmethod
    def explain_spending_increase(
        cls, db: Session, user_id: str, sym: str = "₹"
    ) -> dict[str, Any]:
        now = date.today()
        y_prev, m_prev = shift_months(now, -1)
        s_prev, e_prev = month_bounds(y_prev, m_prev)
        s_cur, e_cur = month_bounds(now.year, now.month)
        p1 = {"start": s_prev, "end": e_prev, "label": f"{calendar.month_name[m_prev]} {y_prev}"}
        p2 = {"start": s_cur, "end": e_cur, "label": f"{calendar.month_name[now.month]} {now.year}"}
        comp = cls.compare_periods(db, user_id, p1, p2, sym=sym)

        map_prev = {b["name"]: b["amount"] for b in comp["p1"]["breakdown"]}
        map_cur = {b["name"]: b["amount"] for b in comp["p2"]["breakdown"]}
        drivers = []
        for cat in set(map_prev.keys()) | set(map_cur.keys()):
            delta = round(map_cur.get(cat, 0.0) - map_prev.get(cat, 0.0), 2)
            if delta > 0:
                drivers.append({"category": cat, "delta": delta, "current": map_cur.get(cat, 0.0), "prev": map_prev.get(cat, 0.0)})
        drivers.sort(key=lambda d: d["delta"], reverse=True)
        return {**comp, "drivers": drivers[:3], "p1_label": p1["label"], "p2_label": p2["label"]}
