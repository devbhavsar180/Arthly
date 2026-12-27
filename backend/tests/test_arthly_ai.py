import io
import os
from datetime import date

import pytest
from fastapi.testclient import TestClient
from PIL import Image, PngImagePlugin
from sqlalchemy import create_engine, event
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

os.environ["APP_ENV"] = "test"
os.environ["DATABASE_URL"] = "sqlite:///:memory:"

from app.core.database import Base, get_db  # noqa: E402
from app.main import app  # noqa: E402

TEST_ENGINE = create_engine(
    "sqlite:///:memory:",
    connect_args={"check_same_thread": False},
    poolclass=StaticPool,
)


@event.listens_for(TEST_ENGINE, "connect")
def _enable_fk(dbapi_connection, _connection_record):
    cursor = dbapi_connection.cursor()
    cursor.execute("PRAGMA foreign_keys=ON")
    cursor.close()


TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=TEST_ENGINE)


@pytest.fixture(autouse=True)
def reset_db():
    Base.metadata.drop_all(bind=TEST_ENGINE)
    Base.metadata.create_all(bind=TEST_ENGINE)
    db = TestingSessionLocal()
    try:
        from app.services.seed import seed_system_defaults

        seed_system_defaults(db)
        db.commit()
    finally:
        db.close()
    yield


@pytest.fixture
def client():
    def _override_db():
        db = TestingSessionLocal()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = _override_db
    c = TestClient(app)
    yield c
    app.dependency_overrides.clear()


def _register_user(client: TestClient, email="ai@example.com", password="StrongPassword123!", name="AI User"):
    res = client.post(
        "/api/v1/auth/register",
        json={"full_name": name, "email": email, "password": password},
    )
    assert res.status_code == 201, res.text
    data = res.json()
    headers = {"Authorization": f"Bearer {data['access_token']}"}
    return data, headers


def _make_png(receipt_meta: str = "", size=(200, 320)) -> bytes:
    buf = io.BytesIO()
    img = Image.new("RGB", size, color=(255, 255, 255))
    if receipt_meta:
        meta = PngImagePlugin.PngInfo()
        meta.add_text("receipt", receipt_meta)
        img.save(buf, format="PNG", pnginfo=meta)
    else:
        img.save(buf, format="PNG")
    return buf.getvalue()


@pytest.mark.parametrize(
    "filename,ocr_text,expected_merchant,expected_category,expected_amount",
    [
        ("zepto.png", "Paid to Zepto Marketplace ₹429.50 18 Dec 2026 02:15 PM UPI Ref 900100200301", "Zepto", "Groceries", 429.5),
        ("instamart.png", "Google Pay Paid to Swiggy Instamart ₹680.00 18 Dec 2026 06:40 PM UPI Ref 900100200302", "Swiggy Instamart", "Groceries", 680.0),
        ("blinkit.png", "PhonePe Paid to Blinkit ₹245 18 Dec 2026 09:05 AM UTR 900100200303", "Blinkit", "Groceries", 245.0),
        ("bigbasket.png", "Paytm Paid to BigBasket ₹1,250.00 17 Dec 2026", "BigBasket", "Groceries", 1250.0),
        ("jiomart.png", "Paid to JioMart ₹540.00 17 Dec 2026", "JioMart", "Groceries", 540.0),
        ("uber.png", "Google Pay Paid to Uber India ₹310.00 18 Dec 2026 08:30 AM UPI Ref 900100200304", "Uber", "Travel", 310.0),
        ("rapido.png", "PhonePe Paid to Rapido Bike ₹78.00 18 Dec 2026 05:12 PM UTR 900100200305", "Rapido", "Travel", 78.0),
        ("ola.png", "Paid to Ola Cabs ₹195.00 18 Dec 2026", "Ola", "Travel", 195.0),
    ],
)
def test_screenshot_merchant_detection_and_categories(
    client: TestClient,
    filename: str,
    ocr_text: str,
    expected_merchant: str,
    expected_category: str,
    expected_amount: float,
):
    _, headers = _register_user(client)
    png = _make_png()
    res = client.post(
        "/api/v1/screenshots/analyze",
        headers=headers,
        files={"file": (filename, png, "image/png")},
        data={"ocr_text": ocr_text},
    )
    assert res.status_code == 201, res.text
    body = res.json()
    shot = body["screenshot"]
    assert shot["merchant_name"] == expected_merchant
    assert shot["extracted_category"] == expected_category
    assert shot["extracted_amount"] == expected_amount
    assert shot["transaction_type"] == "EXPENSE"
    assert shot["status"] == "PENDING_REVIEW"
    assert isinstance(body["processing_time_ms"], int)
    assert body["processing_time_ms"] < 5000


def test_screenshot_unclear_and_ambiguous_amount_asks_confirmation(client: TestClient):
    _, headers = _register_user(client)
    png = _make_png()

    # Case 1: Completely missing amount
    res1 = client.post(
        "/api/v1/screenshots/analyze",
        headers=headers,
        files={"file": ("blurry.png", png, "image/png")},
        data={"ocr_text": "Paid to Zepto order confirmed"},
    )
    assert res1.status_code == 201
    b1 = res1.json()
    assert b1["screenshot"]["merchant_name"] == "Zepto"
    assert b1["screenshot"]["extracted_category"] == "Groceries"
    assert b1["screenshot"]["extracted_amount"] is None
    assert b1["requires_attention"] is True
    assert b1["confirmation_message"] is not None

    # Case 2: Multiple conflicting ₹ amounts without Total/Paid label -> must NOT guess!
    res2 = client.post(
        "/api/v1/screenshots/analyze",
        headers=headers,
        files={"file": ("multi.png", png, "image/png")},
        data={"ocr_text": "Zepto\nItem A ₹120\nItem B ₹340\nWallet ₹500"},
    )
    assert res2.status_code == 201
    b2 = res2.json()
    assert b2["screenshot"]["extracted_amount"] is None
    assert b2["requires_attention"] is True
    assert "multiple amounts" in (b2["confirmation_message"] or "").lower()


def test_screenshot_income_detection_and_time_extraction(client: TestClient):
    _, headers = _register_user(client)
    png = _make_png()
    res = client.post(
        "/api/v1/screenshots/analyze",
        headers=headers,
        files={"file": ("refund.png", png, "image/png")},
        data={"ocr_text": "Google Pay\nReceived from Swiggy\n₹250.00\n18 Dec 2026 03:45 PM\nRefund credited"},
    )
    assert res.status_code == 201
    shot = res.json()["screenshot"]
    assert shot["transaction_type"] == "INCOME"
    assert shot["extracted_amount"] == 250.0
    assert shot["extracted_time"] == "03:45 PM"


def test_default_language_is_english_and_multilingual_chat_detection(client: TestClient):
    reg, headers = _register_user(client)
    assert reg["user"]["settings"]["preferred_voice_language"] == "en"

    conv = client.post("/api/v1/ai/conversations", headers=headers, json={}).json()
    assert conv["language"] == "en"

    # Empty DB English question -> English response
    r_en = client.post(
        f"/api/v1/ai/conversations/{conv['id']}/messages",
        headers=headers,
        json={"content": "How much did I spend this month?"},
    )
    assert r_en.status_code == 200
    assert r_en.json()["assistant_message"]["language"] == "en"
    assert "don't have any transactions" in r_en.json()["assistant_message"]["content"].lower()

    # Gujarati question -> Gujarati response
    r_gu = client.post(
        f"/api/v1/ai/conversations/{conv['id']}/messages",
        headers=headers,
        json={"content": "આ મહિને મારો ખર્ચ કેટલો છે?"},
    )
    assert r_gu.status_code == 200
    assert r_gu.json()["assistant_message"]["language"] == "gu"
    assert any("\u0A80" <= ch <= "\u0AFF" for ch in r_gu.json()["assistant_message"]["content"])

    # Hindi question -> Hindi response
    r_hi = client.post(
        f"/api/v1/ai/conversations/{conv['id']}/messages",
        headers=headers,
        json={"content": "इस महीने मेरा खर्च कितना है?"},
    )
    assert r_hi.status_code == 200
    assert r_hi.json()["assistant_message"]["language"] == "hi"
    assert any("\u0900" <= ch <= "\u097F" for ch in r_hi.json()["assistant_message"]["content"])


def test_chat_history_keeps_latest_10_conversations_and_delete(client: TestClient):
    _, headers = _register_user(client)
    created_ids = []
    for i in range(11):
        res = client.post("/api/v1/ai/conversations", headers=headers, json={"title": f"Chat #{i + 1}"})
        assert res.status_code == 201, res.text
        created_ids.append(res.json()["id"])

    hist = client.get("/api/v1/ai/conversations", headers=headers).json()
    assert len(hist) == 10
    hist_ids = {c["id"] for c in hist}
    # Oldest conversation (#1) must be automatically removed; newest (#11) must be first!
    assert created_ids[0] not in hist_ids
    assert created_ids[-1] in hist_ids
    assert hist[0]["id"] == created_ids[-1]

    # Deleting individual conversation works
    del_res = client.delete(f"/api/v1/ai/conversations/{created_ids[-1]}", headers=headers)
    assert del_res.status_code == 200
    hist_after = client.get("/api/v1/ai/conversations", headers=headers).json()
    assert len(hist_after) == 9


def test_15_question_limit_per_conversation_and_reset_on_new_chat(client: TestClient):
    _, headers = _register_user(client)
    conv = client.post("/api/v1/ai/conversations", headers=headers, json={}).json()
    cid = conv["id"]

    # Send 15 user questions -> all succeed
    for i in range(1, 16):
        res = client.post(
            f"/api/v1/ai/conversations/{cid}/messages",
            headers=headers,
            json={"content": f"How much did I spend this month? ({i})"},
        )
        assert res.status_code == 200, res.text
        body = res.json()
        assert body["conversation"]["user_message_count"] == i
        if i < 15:
            assert body["limit_reached"] is False
            assert body["remaining_questions"] == 15 - i
        else:
            assert body["limit_reached"] is True
            assert body["remaining_questions"] == 0
            assert body["limit_message"] == "You have reached the 15-message limit for this chat. Start a new chat to continue."

    # 16th question MUST be blocked by backend
    blocked = client.post(
        f"/api/v1/ai/conversations/{cid}/messages",
        headers=headers,
        json={"content": "One more question"},
    )
    assert blocked.status_code == 429
    assert blocked.json()["detail"] == "You have reached the 15-message limit for this chat. Start a new chat to continue."

    # Starting a new chat resets counter cleanly to 0 and keeps old chat in History
    new_conv = client.post("/api/v1/ai/conversations", headers=headers, json={}).json()
    assert new_conv["id"] != cid
    assert new_conv["user_message_count"] == 0
    assert new_conv["remaining_questions"] == 15

    ok_new = client.post(
        f"/api/v1/ai/conversations/{new_conv['id']}/messages",
        headers=headers,
        json={"content": "How much did I spend this month?"},
    )
    assert ok_new.status_code == 200
    assert ok_new.json()["conversation"]["user_message_count"] == 1

    # Old conversation still exists in history
    hist = client.get("/api/v1/ai/conversations", headers=headers).json()
    assert any(c["id"] == cid and c["limit_reached"] is True for c in hist)


def test_ai_sql_accuracy_monthly_category_merchant_and_comparison(client: TestClient):
    _, headers = _register_user(client)
    cats = client.get("/api/v1/categories", headers=headers).json()
    cat_id = {c["name"]: c["id"] for c in cats if c["type"] == "EXPENSE"}
    salary_id = next(c["id"] for c in cats if c["name"] == "Monthly Salary" and c["type"] == "INCOME")

    # Seed deterministic transactions across Nov 2026 and Dec 2026
    txs = [
        ("INCOME", "November Salary", 50000.0, salary_id, "2026-11-01"),
        ("EXPENSE", "Zepto Grocery Order", 1200.0, cat_id["Groceries"], "2026-11-10"),
        ("EXPENSE", "Swiggy Instamart Snacks", 800.0, cat_id["Groceries"], "2026-11-14"),
        ("EXPENSE", "Swiggy Dinner", 500.0, cat_id["Food"], "2026-11-15"),
        ("EXPENSE", "House Rent", 15000.0, cat_id["Rent"], "2026-11-05"),
        ("EXPENSE", "Zepto Milk", 300.0, cat_id["Groceries"], "2026-12-05"),
        ("EXPENSE", "Rapido Bike Ride", 120.0, cat_id["Travel"], "2026-12-06"),
        ("EXPENSE", "Uber Cab", 400.0, cat_id["Travel"], "2026-12-07"),
    ]
    for ttype, title, amt, cid_cat, tdate in txs:
        r = client.post(
            "/api/v1/transactions",
            headers=headers,
            json={
                "transaction_type": ttype,
                "title": title,
                "amount": amt,
                "category_id": cid_cat,
                "payment_mode": "UPI",
                "transaction_date": tdate,
            },
        )
        assert r.status_code == 201, r.text

    conv = client.post("/api/v1/ai/conversations", headers=headers, json={}).json()
    cid = conv["id"]

    # 1. Monthly expense query (November = 1200 + 800 + 500 + 15000 = 17,500.00; excludes income!)
    r_nov = client.post(f"/api/v1/ai/conversations/{cid}/messages", headers=headers, json={"content": "How much did I spend in November?"}).json()
    assert "17,500.00" in r_nov["assistant_message"]["content"]
    assert r_nov["assistant_message"]["intent"] == "expense_summary"

    # 2. Highest spending category in November (Rent = 15,000.00)
    r_top = client.post(f"/api/v1/ai/conversations/{cid}/messages", headers=headers, json={"content": "Which category has the highest expense in November?"}).json()
    assert "Rent" in r_top["assistant_message"]["content"]
    assert "15,000.00" in r_top["assistant_message"]["content"]

    # 3. Lowest spending category in November (Food = 500.00)
    r_low = client.post(f"/api/v1/ai/conversations/{cid}/messages", headers=headers, json={"content": "Which category has the lowest expense in November?"}).json()
    assert "Food" in r_low["assistant_message"]["content"]
    assert "500.00" in r_low["assistant_message"]["content"]

    # 4. Merchant spend: Zepto in November (1,200.00)
    r_zepto = client.post(f"/api/v1/ai/conversations/{cid}/messages", headers=headers, json={"content": "How much did I spend at Zepto in November?"}).json()
    assert "1,200.00" in r_zepto["assistant_message"]["content"]

    # 5. Swiggy must NOT double-count Swiggy Instamart! (Swiggy = 500.00, NOT 1,300.00)
    r_swiggy = client.post(f"/api/v1/ai/conversations/{cid}/messages", headers=headers, json={"content": "How much did I spend at Swiggy in November?"}).json()
    assert "500.00" in r_swiggy["assistant_message"]["content"]
    assert "1,300.00" not in r_swiggy["assistant_message"]["content"]

    # 6. Compare November and December (Nov: 17,500.00 vs Dec: 820.00)
    r_cmp = client.post(f"/api/v1/ai/conversations/{cid}/messages", headers=headers, json={"content": "Compare November and December."}).json()
    assert "17,500.00" in r_cmp["assistant_message"]["content"]
    assert "820.00" in r_cmp["assistant_message"]["content"]
    assert r_cmp["assistant_message"]["intent"] == "compare_months"

    # 7. Fuzzy typo merchant query (zpeto -> Zepto in Dec = 300.00)
    r_fuzzy = client.post(f"/api/v1/ai/conversations/{cid}/messages", headers=headers, json={"content": "How much did I spend at zpeto in December?"}).json()
    assert "300.00" in r_fuzzy["assistant_message"]["content"]

    # 8. Unsupported question clearly states limitation
    r_unsup = client.post(f"/api/v1/ai/conversations/{cid}/messages", headers=headers, json={"content": "What is the weather in Ahmedabad today?"}).json()
    assert r_unsup["assistant_message"]["intent"] == "unsupported"


def test_voice_entry_multilingual_examples_and_merchant_detection(client: TestClient):
    _, headers = _register_user(client)

    cases = [
        ("I spent 250 rupees on groceries.", "en", 250.0, "Groceries", "EXPENSE", None),
        ("Today I spent 100 rupees on petrol.", "en", 100.0, "Travel", "EXPENSE", None),
        ("Add 500 rupees Zepto expense.", "en", 500.0, "Groceries", "EXPENSE", "Zepto"),
        ("I received 5000 rupees salary.", "en", 5000.0, "Monthly Salary", "INCOME", None),
        ("મેં આજે 250 રૂપિયા શાકભાજી માટે ખર્ચ્યા.", "auto", 250.0, "Groceries", "EXPENSE", None),
        ("આજે 500 રૂપિયા પેટ્રોલમાં ખર્ચ્યા.", "auto", 500.0, "Travel", "EXPENSE", None),
    ]
    for text, lang, exp_amt, exp_cat, exp_type, exp_merchant in cases:
        res = client.post(
            "/api/v1/voice/parse",
            headers=headers,
            json={"text": text, "language": lang},
        )
        assert res.status_code == 200, f"{text}: {res.text}"
        txs = res.json()["transactions"]
        assert len(txs) >= 1, text
        tx = txs[0]
        assert float(tx["amount"]) == exp_amt, f"{text}: got {tx}"
        assert tx["category_name"] == exp_cat, f"{text}: got {tx}"
        assert tx["transaction_type"] == exp_type, f"{text}: got {tx}"
        if exp_merchant:
            assert tx["merchant_name"] == exp_merchant, f"{text}: got {tx}"


def test_notifications_tx_added_bill_reminders_prefs_and_token_validation(client: TestClient):
    _, headers = _register_user(client)
    cats = client.get("/api/v1/categories", headers=headers).json()
    food_id = next(c["id"] for c in cats if c["name"] == "Food")
    rent_id = next(c["id"] for c in cats if c["name"] == "Rent")
    salary_id = next(c["id"] for c in cats if c["name"] == "Monthly Salary")

    # 1. Invalid Expo push token rejected cleanly
    bad_tok = client.put(
        "/api/v1/notifications/preferences",
        headers=headers,
        json={"expo_push_token": "not-a-valid-token"},
    )
    assert bad_tok.status_code == 400

    # 2. Valid preferences update including tts_auto_speak & bill_reminders_enabled
    ok_pref = client.put(
        "/api/v1/notifications/preferences",
        headers=headers,
        json={
            "tts_auto_speak": True,
            "tts_language": "gu",
            "bill_reminders_enabled": True,
            "transaction_alerts_enabled": True,
        },
    )
    assert ok_pref.status_code == 200
    assert ok_pref.json()["tts_auto_speak"] is True
    assert ok_pref.json()["tts_language"] == "gu"

    # 3. Adding Expense and Income creates notifications with delivery_status
    today = date.today()
    client.post(
        "/api/v1/transactions",
        headers=headers,
        json={
            "transaction_type": "EXPENSE",
            "title": "Lunch",
            "amount": 250.0,
            "category_id": food_id,
            "payment_mode": "UPI",
            "transaction_date": today.isoformat(),
        },
    )
    client.post(
        "/api/v1/transactions",
        headers=headers,
        json={
            "transaction_type": "INCOME",
            "title": "Bonus Payout",
            "amount": 5000.0,
            "category_id": salary_id,
            "transaction_date": today.isoformat(),
        },
    )

    notifs = client.get("/api/v1/notifications", headers=headers).json()["items"]
    types = {n["notification_type"] for n in notifs}
    assert "EXPENSE_ADDED" in types
    assert "INCOME_ADDED" in types
    assert all("delivery_status" in n for n in notifs)

    # 4. Recurring bill reminder: add Rent in previous month -> smart check emits deduplicated BILL_REMINDER
    prev_m = 12 if today.month == 1 else today.month - 1
    prev_y = today.year - 1 if today.month == 1 else today.year
    client.post(
        "/api/v1/transactions",
        headers=headers,
        json={
            "transaction_type": "EXPENSE",
            "title": "House Rent",
            "amount": 12000.0,
            "category_id": rent_id,
            "payment_mode": "UPI",
            "transaction_date": date(prev_y, prev_m, 5).isoformat(),
        },
    )
    rem1 = client.post("/api/v1/notifications/check-reminders", headers=headers).json()
    assert any(n["notification_type"] == "BILL_REMINDER" for n in rem1["notifications"])
    # Second check must NOT duplicate!
    rem2 = client.post("/api/v1/notifications/check-reminders", headers=headers).json()
    assert not any(n["notification_type"] == "BILL_REMINDER" for n in rem2["notifications"])

    # 5. Test notification endpoint works
    test_n = client.post("/api/v1/notifications/test", headers=headers)
    assert test_n.status_code == 200
    assert test_n.json()["notification"]["title"] == "Arthly Test Notification"


def test_ai_voice_transaction_draft_confirmation_and_multilingual(client: TestClient):
    _, headers = _register_user(client)
    conv = client.post("/api/v1/ai/conversations", headers=headers, json={}).json()
    cid = conv["id"]

    cases = [
        ("Add 30 rupees in food expense.", "en", "EXPENSE", 30.0, "Food"),
        ("Add 250 rupees grocery expense.", "en", "EXPENSE", 250.0, "Groceries"),
        ("Add 100 rupees petrol expense.", "en", "EXPENSE", 100.0, "Travel"),
        ("I spent 500 rupees on Zepto.", "en", "EXPENSE", 500.0, "Groceries"),
        ("Add 5000 rupees salary income.", "en", "INCOME", 5000.0, "Monthly Salary"),
        ("મેં આજે 100 રૂપિયા ખાવામાં ખર્ચ્યા.", "gu", "EXPENSE", 100.0, "Food"),
        ("मैंने आज 250 रुपये सब्जी पर खर्च किए।", "hi", "EXPENSE", 250.0, "Groceries"),
    ]

    first_draft = None
    for text, exp_lang, exp_type, exp_amt, exp_cat in cases:
        res = client.post(
            f"/api/v1/ai/conversations/{cid}/messages",
            headers=headers,
            json={"content": text, "language": "auto"},
        )
        assert res.status_code == 200, f"{text}: {res.text}"
        msg = res.json()["assistant_message"]
        assert msg["intent"] == "add_transaction", f"{text}: {msg}"
        assert msg["language"] == exp_lang, f"{text}: got lang {msg['language']}"
        draft = msg["metadata_json"]["transaction_draft"]
        assert draft["transaction_type"] == exp_type, f"{text}: {draft}"
        assert draft["amount"] == exp_amt, f"{text}: {draft}"
        assert draft["category_name"] == exp_cat, f"{text}: {draft}"
        assert draft["category_id"], f"{text}: missing category_id"
        assert draft["status"] == "PENDING_CONFIRMATION"
        assert draft["idempotency_key"]
        if first_draft is None:
            first_draft = draft

    # CRITICAL: None of these drafts should have been auto-saved into the DB!
    txs_before = client.get("/api/v1/transactions", headers=headers).json()
    assert len(txs_before["items"]) == 0

    # Confirming the first draft via existing POST /transactions persists it immediately
    saved = client.post(
        "/api/v1/transactions",
        headers=headers,
        json={
            "transaction_type": first_draft["transaction_type"],
            "title": first_draft["title"],
            "amount": first_draft["amount"],
            "category_id": first_draft["category_id"],
            "payment_mode": first_draft["payment_mode"] or "Cash",
            "transaction_date": first_draft["transaction_date"],
            "notes": first_draft["notes"],
        },
    )
    assert saved.status_code == 201, saved.text
    txs_after = client.get("/api/v1/transactions", headers=headers).json()
    assert len(txs_after["items"]) == 1
    assert float(txs_after["items"][0]["amount"]) == 30.0

    # Missing amount must ask for clarification instead of guessing
    missing = client.post(
        f"/api/v1/ai/conversations/{cid}/messages",
        headers=headers,
        json={"content": "Add food expense", "language": "en"},
    ).json()["assistant_message"]
    assert missing["intent"] == "add_transaction"
    assert missing["metadata_json"].get("transaction_draft") is None
    assert "amount" in missing["metadata_json"].get("missing_fields", [])


def test_ai_monthly_comparison_graph_metadata(client: TestClient):
    _, headers = _register_user(client)
    cats = client.get("/api/v1/categories", headers=headers).json()
    cat_id = {c["name"]: c["id"] for c in cats if c["type"] == "EXPENSE"}

    txs = [
        ("EXPENSE", "Zepto", 1200.0, cat_id["Groceries"], "2026-11-03"),
        ("EXPENSE", "Rent", 15000.0, cat_id["Rent"], "2026-11-05"),
        ("EXPENSE", "Food", 800.0, cat_id["Food"], "2026-11-12"),
        ("EXPENSE", "Zepto", 900.0, cat_id["Groceries"], "2026-12-04"),
        ("EXPENSE", "Rapido", 150.0, cat_id["Travel"], "2026-12-08"),
        ("EXPENSE", "Rent", 12000.0, cat_id["Rent"], "2026-12-05"),
    ]
    for ttype, title, amt, cid_cat, tdate in txs:
        client.post(
            "/api/v1/transactions",
            headers=headers,
            json={
                "transaction_type": ttype,
                "title": title,
                "amount": amt,
                "category_id": cid_cat,
                "payment_mode": "UPI",
                "transaction_date": tdate,
            },
        )

    conv = client.post("/api/v1/ai/conversations", headers=headers, json={}).json()
    res = client.post(
        f"/api/v1/ai/conversations/{conv['id']}/messages",
        headers=headers,
        json={"content": "Compare November and December"},
    )
    assert res.status_code == 200
    comp = res.json()["assistant_message"]["metadata_json"]["comparison"]
    assert comp["month_1"]["expenses"] == 17000.0
    assert comp["month_2"]["expenses"] == 13050.0
    assert comp["expense_diff"] == -3950.0
    assert comp["expense_pct_change"] == -23.2
    assert comp["direction"] == "decrease"
    assert comp["highest_category"]["category"] == "Rent"
    assert comp["lowest_category"]["category"] == "Travel"
    assert len(comp["monthly_bar_series"]) == 2
    assert len(comp["category_comparison"]) == 4
    assert len(comp["daily_trend_series"]) >= 30
    assert isinstance(comp["is_month_to_date"], bool)


def test_screenshot_payment_status_amount_ranking_and_preprocessing(client: TestClient):
    from app.services.screenshot_ocr import (
        detect_payment_status,
        parse_upi_ocr_text,
        preprocess_image_for_ocr,
    )

    # 1. Order receipt with Item Total, Discount, You Saved, Handling Fee, Grand Total
    receipt = (
        "Zepto Order Delivered\n"
        "Item Total ₹520.00\n"
        "Handling Fee ₹10.00\n"
        "Discount -₹80.00\n"
        "You Saved ₹120.00\n"
        "Grand Total ₹450.00\n"
        "12 Dec 2026 07:45 PM\n"
        "UPI Ref 412345678901\n"
    )
    parsed = parse_upi_ocr_text(receipt)
    assert parsed["merchant_name"] == "Zepto"
    assert parsed["category"] == "Groceries"
    assert parsed["amount"] == 450.0
    assert parsed["payment_status"] == "SUCCESS"

    # 2. Failed payment detection MUST flag attention and warn user
    failed = parse_upi_ocr_text("Payment Failed\nRapido Bike Ride\nPaid ₹349\nUPI Ref 998877665544")
    assert failed["merchant_name"] == "Rapido"
    assert failed["category"] == "Travel"
    assert failed["payment_status"] == "FAILED"
    assert "FAILED" in (failed["confirmation_message"] or "")

    # 3. Pending payment detection
    assert detect_payment_status("Payment Pending for Uber Cab ₹220") == "PENDING"
    assert detect_payment_status("Refund Processed ₹180 Blinkit") == "REFUNDED"
    assert detect_payment_status("Money sent successfully to Swiggy Instamart ₹310") == "SUCCESS"

    # 4. End-to-end API returns payment_status & handles tiny dark-mode + large light-mode PNGs
    _, headers = _register_user(client)
    for bg, size in [((15, 20, 30), (320, 560)), ((250, 250, 250), (2200, 1100))]:
        img = Image.new("RGB", size, color=bg)
        buf = io.BytesIO()
        img.save(buf, format="PNG")
        processed = preprocess_image_for_ocr(buf.getvalue())
        assert len(processed) > 0

        res = client.post(
            "/api/v1/screenshots/analyze",
            headers=headers,
            files={"file": ("rapido_failed.png", buf.getvalue(), "image/png")},
            data={"ocr_text": "Payment Failed\nRapido Auto\n₹145\n2026-12-19"},
        )
        assert res.status_code == 201, res.text
        data = res.json()
        assert data["screenshot"]["merchant_name"] == "Rapido"
        assert data["screenshot"]["extracted_category"] == "Travel"
        assert data["screenshot"]["payment_status"] == "FAILED"
        assert data["requires_attention"] is True


def test_financial_advice_intent_and_groq_fallback(client: TestClient):
    _, headers = _register_user(client)
    cats = client.get("/api/v1/categories", headers=headers).json()
    food_id = next(c["id"] for c in cats if c["name"] == "Food")
    salary_id = next(c["id"] for c in cats if c["name"] == "Monthly Salary")

    from datetime import date
    today_iso = date.today().isoformat()
    client.post(
        "/api/v1/transactions",
        headers=headers,
        json={"transaction_type": "INCOME", "title": "Salary", "amount": 50000.0, "category_id": salary_id, "transaction_date": today_iso},
    )
    client.post(
        "/api/v1/transactions",
        headers=headers,
        json={"transaction_type": "EXPENSE", "title": "Dining", "amount": 12000.0, "category_id": food_id, "payment_mode": "UPI", "transaction_date": today_iso},
    )

    conv = client.post("/api/v1/ai/conversations", headers=headers, json={}).json()
    res = client.post(
        f"/api/v1/ai/conversations/{conv['id']}/messages",
        headers=headers,
        json={"content": "How can I save more money this month?"},
    )
    assert res.status_code == 200
    msg = res.json()["assistant_message"]
    assert msg["intent"] == "financial_advice"
    assert "50,000.00" in msg["content"]
    assert "12,000.00" in msg["content"]
    assert msg["metadata_json"]["ai_engine"] == "sql-local"


def test_groq_vision_normalization_and_merchant_rules():
    from app.services.screenshot_ocr import _normalize_groq_extraction

    # 1. Rapido MUST ALWAYS map to Travel even if Groq wrongly returns Groceries!
    rapido = _normalize_groq_extraction({
        "merchant_name": "Rapido Bike",
        "amount": 115.5,
        "amount_ambiguous": False,
        "transaction_date": "2026-12-27",
        "transaction_type": "EXPENSE",
        "payment_app": "Google Pay",
        "payment_mode": "UPI",
        "payment_status": "SUCCESS",
        "category": "Groceries",  # intentionally wrong model output
        "confidence": 0.9,
        "summary_text": "Paid to Rapido Bike ₹115.50",
    })
    assert rapido["merchant_name"] == "Rapido"
    assert rapido["category"] == "Travel"
    assert rapido["amount"] == 115.5
    assert rapido["payment_status"] == "SUCCESS"
    assert rapido["confidence"] >= 0.85

    # 2. Grocery apps MUST map to Groceries
    for name, expected in [
        ("Zepto Marketplace", "Zepto"),
        ("Swiggy Instamart", "Swiggy Instamart"),
        ("Blinkit", "Blinkit"),
        ("BigBasket", "BigBasket"),
        ("JioMart", "JioMart"),
    ]:
        out = _normalize_groq_extraction({
            "merchant_name": name,
            "amount": 320,
            "payment_status": "SUCCESS",
            "category": "Others",
            "confidence": 0.88,
        })
        assert out["merchant_name"] == expected
        assert out["category"] == "Groceries"

    # 3. Ambiguous amount -> never guess, low confidence & confirmation prompt
    amb = _normalize_groq_extraction({
        "merchant_name": "Zepto",
        "amount": 499,
        "amount_ambiguous": True,
        "payment_status": "SUCCESS",
        "confidence": 0.92,
    })
    assert amb["amount"] is None
    assert amb["confidence"] <= 0.45
    assert "Multiple amounts" in (amb["confirmation_message"] or "")

    # 4. Failed payment -> warning confirmation message
    fail = _normalize_groq_extraction({
        "merchant_name": "Uber India",
        "amount": 210,
        "payment_status": "FAILED",
        "category": "Others",
        "confidence": 0.85,
    })
    assert fail["merchant_name"] == "Uber"
    assert fail["category"] == "Travel"
    assert "FAILED" in (fail["confirmation_message"] or "")



