import calendar
import logging
import re
import time
from datetime import date, datetime, timezone
from decimal import Decimal
from typing import Any

import httpx
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.core.database import SessionLocal
from app.models.category import Category
from app.models.finance_plus import (
    Budget,
    BudgetAlertLog,
    Notification,
    NotificationPreference,
    SavingsGoal,
)
from app.models.transaction import Transaction

logger = logging.getLogger("arthly.notifications")

EXPO_PUSH_SEND_URL = "https://exp.host/--/api/v2/push/send"
EXPO_PUSH_RECEIPTS_URL = "https://exp.host/--/api/v2/push/getReceipts"
_EXPO_TOKEN_RE = re.compile(r"^(?:ExponentPushToken|ExpoPushToken)\[[A-Za-z0-9_\-]+\]$")

# Map notification types to Android channels & preference flags
_CHANNEL_BY_TYPE: dict[str, str] = {
    "EXPENSE_ADDED": "arthly_transactions",
    "INCOME_ADDED": "arthly_transactions",
    "BUDGET_WARNING": "arthly_alerts",
    "BUDGET_EXCEEDED": "arthly_alerts",
    "UNUSUAL_SPENDING": "arthly_alerts",
    "BILL_REMINDER": "arthly_reminders",
    "RECURRING_REMINDER": "arthly_reminders",
    "GOAL_REMINDER": "arthly_reminders",
    "GOAL_PROGRESS": "arthly_alerts",
    "GOAL_COMPLETED": "arthly_alerts",
    "GOAL_CONTRIBUTION": "arthly_transactions",
    "MONTHLY_SUMMARY": "arthly_reminders",
}


def is_valid_expo_push_token(token: str | None) -> bool:
    return bool(token and _EXPO_TOKEN_RE.match(token.strip()))


def get_or_create_preferences(db: Session, user_id: str) -> NotificationPreference:
    prefs = db.query(NotificationPreference).filter(NotificationPreference.user_id == user_id).first()
    if not prefs:
        prefs = NotificationPreference(user_id=user_id)
        db.add(prefs)
        db.flush()
    return prefs


def _send_expo_push_with_retry(
    token: str,
    title: str,
    body: str,
    data: dict[str, Any],
    channel_id: str,
    max_attempts: int = 3,
) -> dict[str, Any]:
    """Send a push notification via Expo Push API with exponential backoff retry.

    Returns dict with keys: status ('SENT'|'FAILED'|'INVALID_TOKEN'), ticket_id, error, attempts.
    """
    payload = {
        "to": token,
        "title": title[:160],
        "body": body[:500],
        "sound": "default",
        "priority": "high",
        "channelId": channel_id,
        "data": data,
    }
    last_error = None
    for attempt in range(1, max_attempts + 1):
        try:
            with httpx.Client(timeout=8.0) as client:
                resp = client.post(
                    EXPO_PUSH_SEND_URL,
                    json=payload,
                    headers={"Accept": "application/json", "Content-Type": "application/json"},
                )
            if resp.status_code == 200:
                body_json = resp.json()
                ticket = body_json.get("data") or {}
                if isinstance(ticket, list) and ticket:
                    ticket = ticket[0]
                if ticket.get("status") == "ok":
                    return {
                        "status": "SENT",
                        "ticket_id": ticket.get("id"),
                        "error": None,
                        "attempts": attempt,
                    }
                details = ticket.get("details") or {}
                err_code = details.get("error") or ticket.get("message") or "Expo push error"
                if err_code in ("DeviceNotRegistered", "InvalidCredentials"):
                    return {
                        "status": "INVALID_TOKEN",
                        "ticket_id": None,
                        "error": str(err_code)[:240],
                        "attempts": attempt,
                    }
                last_error = str(err_code)[:240]
            elif resp.status_code in (429, 500, 502, 503, 504):
                last_error = f"HTTP {resp.status_code}"
            else:
                return {
                    "status": "FAILED",
                    "ticket_id": None,
                    "error": f"HTTP {resp.status_code}",
                    "attempts": attempt,
                }
        except Exception as exc:
            last_error = type(exc).__name__

        if attempt < max_attempts:
            time.sleep(0.35 * (2 ** (attempt - 1)))

    return {"status": "FAILED", "ticket_id": None, "error": last_error, "attempts": max_attempts}


def deliver_push_for_notification_ids(notification_ids: list[str]) -> None:
    """Background task worker: delivers pending Expo push notifications safely with retries."""
    if not notification_ids:
        return
    db = SessionLocal()
    try:
        rows = db.query(Notification).filter(Notification.id.in_(notification_ids)).all()
        if not rows:
            return
        user_ids = {r.user_id for r in rows}
        prefs_map = {
            p.user_id: p
            for p in db.query(NotificationPreference)
            .filter(NotificationPreference.user_id.in_(user_ids))
            .all()
        }
        now = datetime.now(timezone.utc)
        for notif in rows:
            if notif.delivery_status in ("SENT", "RECEIPT_OK", "SKIPPED"):
                continue
            prefs = prefs_map.get(notif.user_id)
            if not prefs or not prefs.push_enabled or not prefs.expo_push_token:
                notif.delivery_status = "SKIPPED"
                continue
            token = prefs.expo_push_token.strip()
            if not is_valid_expo_push_token(token):
                notif.delivery_status = "INVALID_TOKEN"
                notif.delivery_error = "Invalid Expo push token format"
                prefs.expo_push_token = None
                continue

            channel_id = _CHANNEL_BY_TYPE.get(notif.notification_type, "arthly_alerts")
            res = _send_expo_push_with_retry(
                token=token,
                title=notif.title,
                body=notif.message,
                data={
                    "notification_id": notif.id,
                    "notification_type": notif.notification_type,
                    "action_url": notif.action_url or "/notifications",
                },
                channel_id=channel_id,
            )
            notif.delivery_status = res["status"]
            notif.delivery_attempts = int(notif.delivery_attempts or 0) + int(res["attempts"] or 1)
            notif.delivery_error = res["error"]
            notif.expo_ticket_id = res["ticket_id"]
            if res["status"] == "SENT":
                notif.delivered_at = now
            elif res["status"] == "INVALID_TOKEN":
                prefs.expo_push_token = None
                logger.info("Cleared unregistered push token for user_id=%s", notif.user_id)
        db.commit()
    except Exception as exc:
        db.rollback()
        logger.warning("Push delivery worker error: %s", type(exc).__name__)
    finally:
        db.close()


def sync_expo_push_receipts(db: Session, user_id: str) -> dict[str, int]:
    """Query Expo Push Receipts API for sent notifications to confirm real device delivery."""
    sent = (
        db.query(Notification)
        .filter(
            Notification.user_id == user_id,
            Notification.delivery_status == "SENT",
            Notification.expo_ticket_id.isnot(None),
        )
        .order_by(Notification.created_at.desc())
        .limit(50)
        .all()
    )
    if not sent:
        return {"checked": 0, "confirmed": 0, "failed": 0, "invalid_tokens": 0}

    ticket_ids = [n.expo_ticket_id for n in sent if n.expo_ticket_id]
    try:
        with httpx.Client(timeout=10.0) as client:
            resp = client.post(
                EXPO_PUSH_RECEIPTS_URL,
                json={"ids": ticket_ids},
                headers={"Accept": "application/json", "Content-Type": "application/json"},
            )
        if resp.status_code != 200:
            return {"checked": len(ticket_ids), "confirmed": 0, "failed": 0, "invalid_tokens": 0}
        receipts = (resp.json() or {}).get("data") or {}
    except Exception:
        return {"checked": len(ticket_ids), "confirmed": 0, "failed": 0, "invalid_tokens": 0}

    confirmed = 0
    failed = 0
    invalid = 0
    prefs = get_or_create_preferences(db, user_id)

    for n in sent:
        rec = receipts.get(n.expo_ticket_id or "")
        if not rec:
            continue
        if rec.get("status") == "ok":
            n.delivery_status = "RECEIPT_OK"
            n.delivery_error = None
            confirmed += 1
        else:
            err = (rec.get("details") or {}).get("error") or rec.get("message") or "Delivery failed"
            if err in ("DeviceNotRegistered", "InvalidCredentials"):
                n.delivery_status = "INVALID_TOKEN"
                prefs.expo_push_token = None
                invalid += 1
            else:
                n.delivery_status = "FAILED"
                failed += 1
            n.delivery_error = str(err)[:240]

    db.commit()
    return {"checked": len(ticket_ids), "confirmed": confirmed, "failed": failed, "invalid_tokens": invalid}


def create_notification(
    db: Session,
    user_id: str,
    title: str,
    message: str,
    notification_type: str,
    severity: str = "info",
    action_url: str | None = None,
    dedup_key: str | None = None,
    metadata: dict[str, Any] | None = None,
) -> Notification | None:
    """Create a centralized user notification respecting user preferences and dedup keys."""
    prefs = get_or_create_preferences(db, user_id)

    if notification_type in ("BUDGET_WARNING", "BUDGET_EXCEEDED") and not prefs.budget_alerts_enabled:
        return None
    if notification_type in ("GOAL_PROGRESS", "GOAL_COMPLETED", "GOAL_CONTRIBUTION") and not prefs.goal_alerts_enabled:
        return None
    if notification_type == "GOAL_REMINDER" and not prefs.reminders_enabled:
        return None
    if notification_type in ("BILL_REMINDER", "RECURRING_REMINDER") and not getattr(prefs, "bill_reminders_enabled", True):
        return None
    if notification_type in ("EXPENSE_ADDED", "INCOME_ADDED") and not getattr(prefs, "transaction_alerts_enabled", True):
        return None
    if notification_type == "UNUSUAL_SPENDING" and not prefs.unusual_spending_enabled:
        return None
    if notification_type == "MONTHLY_SUMMARY" and not prefs.monthly_summary_enabled:
        return None

    if dedup_key:
        existing = (
            db.query(Notification.id)
            .filter(Notification.user_id == user_id, Notification.dedup_key == dedup_key)
            .first()
        )
        if existing:
            return None

    initial_status = "PENDING" if (prefs.push_enabled and prefs.expo_push_token) else "SKIPPED"
    notif = Notification(
        user_id=user_id,
        title=title[:160],
        message=message,
        notification_type=notification_type,
        severity=severity,
        is_read=False,
        action_url=action_url,
        dedup_key=dedup_key,
        metadata_json=metadata,
        delivery_status=initial_status,
        delivery_attempts=0,
    )
    db.add(notif)
    db.flush()
    return notif


def notify_transaction_added(db: Session, tx: Transaction, currency_symbol: str = "₹") -> Notification | None:
    """Create immediate confirmation notification when an expense or income is recorded."""
    amt_str = f"{currency_symbol}{float(tx.amount):,.2f}"
    cat_name = tx.category.name if tx.category else "General"
    if tx.transaction_type == "INCOME":
        return create_notification(
            db=db,
            user_id=tx.user_id,
            title=f"Income Added: {amt_str}",
            message=f"'{tx.title}' ({amt_str}) was added under {cat_name}.",
            notification_type="INCOME_ADDED",
            severity="success",
            action_url="/transactions",
            dedup_key=f"tx_added:{tx.id}",
            metadata={"transaction_id": tx.id, "type": "INCOME"},
        )
    return create_notification(
        db=db,
        user_id=tx.user_id,
        title=f"Expense Added: {amt_str}",
        message=f"'{tx.title}' ({amt_str}) was recorded under {cat_name}.",
        notification_type="EXPENSE_ADDED",
        severity="info",
        action_url="/transactions",
        dedup_key=f"tx_added:{tx.id}",
        metadata={"transaction_id": tx.id, "type": "EXPENSE"},
    )


def evaluate_budgets_for_user(
    db: Session,
    user_id: str,
    month: int,
    year: int,
) -> list[Notification]:
    """Evaluate budgets using SQL GROUP BY aggregation and emit deduplicated threshold alerts."""
    budgets = (
        db.query(Budget)
        .filter(Budget.user_id == user_id, Budget.month == month, Budget.year == year)
        .all()
    )
    if not budgets:
        return []

    last_day = calendar.monthrange(year, month)[1]
    start_d = date(year, month, 1)
    end_d = date(year, month, last_day)

    # SQL GROUP BY instead of loading all monthly transactions into RAM
    agg_rows = (
        db.query(Transaction.category_id, func.coalesce(func.sum(Transaction.amount), 0))
        .filter(
            Transaction.user_id == user_id,
            Transaction.transaction_type == "EXPENSE",
            Transaction.transaction_date >= start_d,
            Transaction.transaction_date <= end_d,
        )
        .group_by(Transaction.category_id)
        .all()
    )
    spent_by_cat: dict[str, Decimal] = {cid: Decimal(str(tot)) for cid, tot in agg_rows}
    total_spent = sum(spent_by_cat.values(), Decimal("0.00"))

    cat_names = {
        c.id: c.name
        for c in db.query(Category.id, Category.name).filter(Category.user_id == user_id).all()
    }

    created_alerts: list[Notification] = []
    month_label = f"{calendar.month_name[month]} {year}"

    for b in budgets:
        limit_amt = Decimal(str(b.limit_amount))
        if limit_amt <= 0:
            continue

        spent = total_spent if b.category_id is None else spent_by_cat.get(b.category_id, Decimal("0.00"))
        pct = float((spent / limit_amt) * Decimal("100"))
        scope_label = "Overall Monthly Budget" if b.category_id is None else f"{cat_names.get(b.category_id, 'Category')} Budget"

        existing_logs = {
            log.threshold_percent
            for log in db.query(BudgetAlertLog.threshold_percent)
            .filter(
                BudgetAlertLog.budget_id == b.id,
                BudgetAlertLog.month == month,
                BudgetAlertLog.year == year,
            )
            .all()
        }

        crossed: list[int] = []
        if pct >= 80:
            crossed.append(80)
        if pct >= 90:
            crossed.append(90)
        if pct >= 100:
            crossed.append(100)
        if pct > 100.001:
            crossed.append(101)

        new_thresholds = [th for th in crossed if th not in existing_logs]
        if not new_thresholds:
            continue

        for th in new_thresholds:
            db.add(
                BudgetAlertLog(
                    budget_id=b.id,
                    user_id=user_id,
                    threshold_percent=th,
                    month=month,
                    year=year,
                )
            )

        highest = max(new_thresholds)
        spent_str = f"₹{float(spent):,.2f}"
        limit_str = f"₹{float(limit_amt):,.2f}"

        if highest == 101:
            title = f"Budget Exceeded: {scope_label}"
            msg = (
                f"You have exceeded your {month_label} {scope_label} ({spent_str} spent vs {limit_str} limit, "
                f"{pct:.0f}% used)."
            )
            ntype = "BUDGET_EXCEEDED"
            severity = "danger"
        elif highest == 100:
            title = f"100% Budget Reached: {scope_label}"
            msg = f"Your {month_label} {scope_label} has reached 100% ({spent_str} of {limit_str})."
            ntype = "BUDGET_EXCEEDED"
            severity = "danger"
        elif highest == 90:
            title = f"90% Budget Warning: {scope_label}"
            msg = f"Warning: {pct:.0f}% of your {month_label} {scope_label} is consumed ({spent_str} of {limit_str})."
            ntype = "BUDGET_WARNING"
            severity = "warning"
        else:
            title = f"80% Budget Alert: {scope_label}"
            msg = f"Heads up: {pct:.0f}% of your {month_label} {scope_label} is used ({spent_str} of {limit_str})."
            ntype = "BUDGET_WARNING"
            severity = "warning"

        notif = create_notification(
            db=db,
            user_id=user_id,
            title=title,
            message=msg,
            notification_type=ntype,
            severity=severity,
            action_url="/budgets",
            dedup_key=f"budget:{b.id}:{year}-{month}:{highest}",
            metadata={"budget_id": b.id, "threshold": highest, "percent": round(pct, 1)},
        )
        if notif:
            created_alerts.append(notif)

    db.flush()
    return created_alerts


def check_unusual_spending(db: Session, tx: Transaction) -> Notification | None:
    """Detect unusually high single expenses relative to user's history in that category."""
    if tx.transaction_type != "EXPENSE":
        return None

    prior = (
        db.query(func.count(Transaction.id), func.avg(Transaction.amount))
        .filter(
            Transaction.user_id == tx.user_id,
            Transaction.category_id == tx.category_id,
            Transaction.transaction_type == "EXPENSE",
            Transaction.id != tx.id,
        )
        .first()
    )
    count = int(prior[0] or 0) if prior else 0
    avg_amt = float(prior[1] or 0.0) if prior else 0.0
    tx_amt = float(tx.amount)

    if count >= 3 and avg_amt > 0 and tx_amt >= max(1000.0, avg_amt * 2.5):
        cat_name = tx.category.name if tx.category else "this category"
        return create_notification(
            db=db,
            user_id=tx.user_id,
            title="Unusual Spending Detected",
            message=(
                f"'{tx.title}' (₹{tx_amt:,.2f}) is significantly higher than your typical ₹{avg_amt:,.0f} "
                f"average in {cat_name}."
            ),
            notification_type="UNUSUAL_SPENDING",
            severity="warning",
            action_url="/transactions",
            dedup_key=f"unusual:{tx.id}",
            metadata={"transaction_id": tx.id, "amount": tx_amt, "category_avg": round(avg_amt, 2)},
        )
    return None


def evaluate_goal_milestones(db: Session, goal: SavingsGoal) -> list[Notification]:
    """Notify user when crossing 25%, 50%, 75%, or 100% completion of a savings goal."""
    target = Decimal(str(goal.target_amount))
    current = Decimal(str(goal.current_amount))
    if target <= 0:
        return []

    pct = float((current / target) * Decimal("100"))
    milestones = [25, 50, 75, 100]
    crossed = [m for m in milestones if pct >= m and m > goal.last_milestone_notified]
    if not crossed:
        return []

    highest = max(crossed)
    goal.last_milestone_notified = highest
    if highest >= 100 and goal.status != "COMPLETED":
        goal.status = "COMPLETED"
        goal.completed_at = datetime.now(timezone.utc)

    created: list[Notification] = []
    if highest >= 100:
        notif = create_notification(
            db=db,
            user_id=goal.user_id,
            title=f"Goal Achieved: {goal.name}!",
            message=(
                f"Congratulations! You reached 100% of your '{goal.name}' target "
                f"(₹{float(current):,.2f} saved)."
            ),
            notification_type="GOAL_COMPLETED",
            severity="success",
            action_url="/savings",
            dedup_key=f"goal:{goal.id}:milestone:100",
            metadata={"goal_id": goal.id, "milestone": 100},
        )
    else:
        remaining = max(0.0, float(target - current))
        notif = create_notification(
            db=db,
            user_id=goal.user_id,
            title=f"{highest}% Savings Goal Reached: {goal.name}",
            message=(
                f"Great progress! You have reached {pct:.0f}% toward '{goal.name}'. "
                f"Only ₹{remaining:,.2f} left to go."
            ),
            notification_type="GOAL_PROGRESS",
            severity="success",
            action_url="/savings",
            dedup_key=f"goal:{goal.id}:milestone:{highest}",
            metadata={"goal_id": goal.id, "milestone": highest},
        )
    if notif:
        created.append(notif)
    db.flush()
    return created


def check_smart_reminders(db: Session, user_id: str) -> list[Notification]:
    """Generate deduplicated goal reminders, recurring/upcoming bill reminders, and monthly summaries."""
    today = date.today()
    created: list[Notification] = []

    # 1. Active savings goal reminders
    active_goals = (
        db.query(SavingsGoal)
        .filter(SavingsGoal.user_id == user_id, SavingsGoal.status == "ACTIVE")
        .all()
    )
    for g in active_goals:
        start_d = g.created_at.date() if g.created_at else today
        total_days = max(1, (g.target_date - start_d).days)
        elapsed_days = max(0, (today - start_d).days)
        target_amt = float(g.target_amount)
        curr_amt = float(g.current_amount)
        pct = (curr_amt / target_amt) * 100 if target_amt > 0 else 0.0

        if g.target_date < today and curr_amt < target_amt:
            n = create_notification(
                db=db,
                user_id=user_id,
                title=f"Goal Deadline Passed: {g.name}",
                message=(
                    f"Target date for '{g.name}' has passed with ₹{target_amt - curr_amt:,.2f} remaining. "
                    "Consider extending your target date or adding a contribution."
                ),
                notification_type="GOAL_REMINDER",
                severity="warning",
                action_url="/savings",
                dedup_key=f"goal_overdue:{g.id}:{today.year}-{today.month:02d}",
            )
            if n:
                created.append(n)
        elif total_days >= 14 and elapsed_days / total_days >= 0.25:
            expected_pct = (elapsed_days / total_days) * 100
            if pct + 10.0 < expected_pct:
                days_left = max(1, (g.target_date - today).days)
                months_left = max(1.0, days_left / 30.0)
                needed_per_month = (target_amt - curr_amt) / months_left
                n = create_notification(
                    db=db,
                    user_id=user_id,
                    title=f"Savings Reminder: {g.name}",
                    message=(
                        f"You are slightly behind schedule on '{g.name}' ({pct:.0f}% saved vs {expected_pct:.0f}% pace). "
                        f"Saving ₹{needed_per_month:,.0f}/month will keep you on track."
                    ),
                    notification_type="GOAL_REMINDER",
                    severity="info",
                    action_url="/savings",
                    dedup_key=f"goal_pace:{g.id}:{today.year}-{today.month:02d}",
                )
                if n:
                    created.append(n)

    # 2. Recurring expense & upcoming bill reminders (from previous month recurring categories)
    prev_month = 12 if today.month == 1 else today.month - 1
    prev_year = today.year - 1 if today.month == 1 else today.year
    last_day_prev = calendar.monthrange(prev_year, prev_month)[1]
    prev_start = date(prev_year, prev_month, 1)
    prev_end = date(prev_year, prev_month, last_day_prev)
    curr_start = date(today.year, today.month, 1)
    curr_end = date(today.year, today.month, calendar.monthrange(today.year, today.month)[1])

    recurring_names = {"rent", "electricity", "internet", "mobile recharge", "bills"}
    prev_bill_rows = (
        db.query(Category.id, Category.name, func.sum(Transaction.amount))
        .join(Category, Category.id == Transaction.category_id)
        .filter(
            Transaction.user_id == user_id,
            Transaction.transaction_type == "EXPENSE",
            Transaction.transaction_date >= prev_start,
            Transaction.transaction_date <= prev_end,
            func.lower(Category.name).in_(recurring_names),
        )
        .group_by(Category.id, Category.name)
        .all()
    )
    if prev_bill_rows:
        curr_cat_ids = {
            row[0]
            for row in db.query(Transaction.category_id)
            .filter(
                Transaction.user_id == user_id,
                Transaction.transaction_type == "EXPENSE",
                Transaction.transaction_date >= curr_start,
                Transaction.transaction_date <= curr_end,
            )
            .distinct()
            .all()
        }
        for cid, cname, prev_amt in prev_bill_rows:
            if cid not in curr_cat_ids:
                n = create_notification(
                    db=db,
                    user_id=user_id,
                    title=f"Upcoming Bill Reminder: {cname}",
                    message=(
                        f"You paid ₹{float(prev_amt):,.0f} for {cname} last month, and it hasn't been logged "
                        f"in {calendar.month_name[today.month]} yet."
                    ),
                    notification_type="BILL_REMINDER",
                    severity="warning",
                    action_url="/add-expense",
                    dedup_key=f"bill_reminder:{cid}:{today.year}-{today.month:02d}",
                )
                if n:
                    created.append(n)

    # 3. Monthly summary reminder (SQL aggregate — no full row loading!)
    prev_totals = (
        db.query(
            Transaction.transaction_type,
            func.coalesce(func.sum(Transaction.amount), 0),
            func.count(Transaction.id),
        )
        .filter(
            Transaction.user_id == user_id,
            Transaction.transaction_date >= prev_start,
            Transaction.transaction_date <= prev_end,
        )
        .group_by(Transaction.transaction_type)
        .all()
    )
    if prev_totals:
        prev_inc = sum(float(tot) for ttype, tot, _ in prev_totals if ttype == "INCOME")
        prev_exp = sum(float(tot) for ttype, tot, _ in prev_totals if ttype == "EXPENSE")
        prev_sav = prev_inc - prev_exp
        n = create_notification(
            db=db,
            user_id=user_id,
            title=f"{calendar.month_name[prev_month]} {prev_year} Financial Summary",
            message=(
                f"Income: ₹{prev_inc:,.0f} • Expenses: ₹{prev_exp:,.0f} • "
                f"Net Savings: ₹{prev_sav:,.0f}. View detailed analytics or download your PDF summary."
            ),
            notification_type="MONTHLY_SUMMARY",
            severity="info",
            action_url="/reports",
            dedup_key=f"monthly_summary:{prev_year}-{prev_month:02d}",
        )
        if n:
            created.append(n)

    db.commit()
    return created
