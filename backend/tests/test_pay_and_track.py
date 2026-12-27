"""Tests for Arthly Pay & Track isolated module (sandbox/fixture transactions only)."""
import io
import os
import uuid
from datetime import date

import pytest
from fastapi.testclient import TestClient
from PIL import Image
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


def _register(client: TestClient):
    email = f"paytrack_{uuid.uuid4().hex[:8]}@example.com"
    r = client.post(
        "/api/v1/auth/register",
        json={"full_name": "PayTrack Tester", "email": email, "password": "StrongPassword!123"},
    )
    assert r.status_code == 201, r.text
    token = r.json()["access_token"]
    return r.json()["user"], {"Authorization": f"Bearer {token}"}


def test_parse_upi_qr_dynamic_static_personal_and_invalid(client: TestClient):
    _, headers = _register(client)

    # Dynamic merchant QR (with amount + MCC 5541 Fuel -> Travel)
    dyn = client.post(
        "/api/v1/payments/parse-qr",
        headers=headers,
        json={"qr_data": "upi://pay?pa=paytmqr28100505@paytm&pn=HPCL%20Petrol%20Pump&mc=5541&am=500.00&cu=INR&tn=Fuel"},
    ).json()
    assert dyn["is_valid_upi"] is True
    assert dyn["qr_type"] == "DYNAMIC"
    assert dyn["merchant_name"] == "HPCL Petrol Pump"
    assert dyn["amount"] == 500.0
    assert dyn["is_likely_personal_vpa"] is False
    assert dyn["suggested_category_name"] == "Travel"
    assert dyn["category_confidence"] >= 0.85

    # Static QR (no amount)
    stat = client.post(
        "/api/v1/payments/parse-qr",
        headers=headers,
        json={"qr_data": "upi://pay?pa=zepto.merchant@icici&pn=Zepto&mc=5411&cu=INR"},
    ).json()
    assert stat["is_valid_upi"] is True
    assert stat["qr_type"] == "STATIC"
    assert stat["amount"] is None
    assert stat["suggested_category_name"] == "Groceries"

    # Personal VPA warning (no MCC)
    pers = client.post(
        "/api/v1/payments/parse-qr",
        headers=headers,
        json={"qr_data": "upi://pay?pa=ramesh123@okaxis&pn=Ramesh%20Kumar"},
    ).json()
    assert pers["is_valid_upi"] is True
    assert pers["is_likely_personal_vpa"] is True
    assert pers["warning"] is not None

    # Invalid / non-UPI QR
    inv = client.post(
        "/api/v1/payments/parse-qr",
        headers=headers,
        json={"qr_data": "https://example.com/not-upi"},
    ).json()
    assert inv["is_valid_upi"] is False
    assert inv["qr_type"] == "INVALID"


def test_prepare_intent_callback_confirm_learning_and_dashboard_sync(client: TestClient):
    _, headers = _register(client)
    cats = client.get("/api/v1/categories", headers=headers).json()
    cat_by_name = {c["name"]: c["id"] for c in cats if c["type"] == "EXPENSE"}

    # 1. Prepare intent (idempotent on same key)
    idem = f"idem_{uuid.uuid4().hex[:12]}"
    p1 = client.post(
        "/api/v1/payments/prepare-intent",
        headers=headers,
        json={
            "merchant_name": "Sunrise Cafe",
            "merchant_upi_id": "sunrisecafe@okhdfcbank",
            "merchant_code": "5812",
            "amount": 240.0,
            "payment_method": "Google Pay",
            "idempotency_key": idem,
        },
    )
    assert p1.status_code == 201, p1.text
    d1 = p1.json()
    assert d1["upi_uri"].startswith("upi://pay?")
    # Must NOT inject fake unsigned tr=ART... reference into intent URI
    assert "tr=ART" not in d1["upi_uri"]
    assert d1["payment_status"] == "INITIATED"
    assert d1["verification_status"] == "UNVERIFIED_CALLBACK"

    # 1. Dynamic signed QR with MATCHING amount: preserve orgid/mode/sign/tr verbatim!
    dyn_signed_qr = "upi://pay?pa=paytmqr28100505@paytm&pn=DemoShop&mc=5411&orgid=159002&mode=02&sign=MEUCIQABC&tr=ORIG999&am=50.00&cu=INR"
    ps_dyn = client.post(
        "/api/v1/payments/prepare-intent",
        headers=headers,
        json={
            "merchant_name": "DemoShop",
            "merchant_upi_id": "paytmqr28100505@paytm",
            "merchant_code": "5411",
            "amount": 50.0,
            "raw_qr": dyn_signed_qr,
        },
    ).json()
    assert ps_dyn["upi_uri"] == dyn_signed_qr
    assert "am=" not in (ps_dyn["upi_uri_no_amount"] or "")
    assert "sign=" not in (ps_dyn["upi_uri_no_amount"] or "")

    # 2. Static signed QR (NO am=) with user-entered amount: MUST STRIP broken sign/orgid/mode/tr!
    static_signed_qr = "upi://pay?pa=paytmqr28100505@paytm&pn=DemoShop&mc=5411&orgid=159002&mode=02&sign=MEUCIQABC&tr=ORIG999&cu=INR"
    ps_stat = client.post(
        "/api/v1/payments/prepare-intent",
        headers=headers,
        json={
            "merchant_name": "DemoShop",
            "merchant_upi_id": "paytmqr28100505@paytm",
            "merchant_code": "5411",
            "amount": 50.0,
            "raw_qr": static_signed_qr,
        },
    ).json()
    assert "sign=" not in ps_stat["upi_uri"]
    assert "orgid=" not in ps_stat["upi_uri"]
    assert "mode=" not in ps_stat["upi_uri"]
    assert "tr=" not in ps_stat["upi_uri"]
    assert "pa=paytmqr28100505@paytm" in ps_stat["upi_uri"]
    assert "mc=5411" in ps_stat["upi_uri"]
    assert "am=50.00" in ps_stat["upi_uri"]
    assert "cu=INR" in ps_stat["upi_uri"]

    p2 = client.post(
        "/api/v1/payments/prepare-intent",
        headers=headers,
        json={
            "merchant_name": "Sunrise Cafe",
            "merchant_upi_id": "sunrisecafe@okhdfcbank",
            "merchant_code": "5812",
            "amount": 240.0,
            "payment_method": "Google Pay",
            "idempotency_key": idem,
        },
    )
    assert p2.json()["upi_transaction_id"] == d1["upi_transaction_id"]

    # 2. Callback reports SUCCESS (must stay UNVERIFIED_CALLBACK — never fake BANK_VERIFIED!)
    cb = client.post(
        "/api/v1/payments/upi-callback",
        headers=headers,
        json={
            "upi_transaction_id": d1["upi_transaction_id"],
            "raw_response": "txnId=UPI12345&responseCode=00&Status=SUCCESS&txnRef=REF99887766",
        },
    )
    assert cb.status_code == 200, cb.text
    cb_data = cb.json()
    assert cb_data["payment_status"] == "SUCCESS"
    assert cb_data["verification_status"] == "UNVERIFIED_CALLBACK"
    assert cb_data["transaction_reference"] == "REF99887766"

    # 3. Confirm expense (override category to Food & learn mapping)
    conf = client.post(
        "/api/v1/payments/confirm-expense",
        headers=headers,
        json={
            "upi_transaction_id": d1["upi_transaction_id"],
            "merchant_name": "Sunrise Cafe",
            "amount": 240.0,
            "category_id": cat_by_name["Food"],
            "payment_method": "Google Pay",
            "learn_mapping": True,
        },
    )
    assert conf.status_code == 201, conf.text
    cdata = conf.json()
    assert cdata["already_saved"] is False
    assert cdata["mapping_learned"] is True

    # 4. Duplicate confirm returns already_saved=True without creating second expense
    conf_dup = client.post(
        "/api/v1/payments/confirm-expense",
        headers=headers,
        json={
            "upi_transaction_id": d1["upi_transaction_id"],
            "merchant_name": "Sunrise Cafe",
            "amount": 240.0,
            "category_id": cat_by_name["Food"],
        },
    ).json()
    assert conf_dup["already_saved"] is True
    assert conf_dup["expense_id"] == cdata["expense_id"]

    # 5. Existing dashboard & transactions immediately reflect the saved expense!
    tx_list = client.get("/api/v1/transactions", headers=headers).json()
    assert len(tx_list["items"]) == 1
    assert float(tx_list["items"][0]["amount"]) == 240.0
    assert tx_list["items"][0]["title"] == "Sunrise Cafe"
    assert "UNVERIFIED_CALLBACK" in (tx_list["items"][0]["notes"] or "")

    today = date.today()
    dash = client.get(f"/api/v1/dashboard?month={today.month}&year={today.year}", headers=headers).json()
    assert float(dash["monthly_summary"]["total_monthly_expenses"]) == 240.0

    # 6. Learned UPI ID mapping now hits 0.98 confidence locally
    recheck = client.post(
        "/api/v1/payments/detect-category",
        headers=headers,
        json={"merchant_name": "Sunrise Cafe", "merchant_upi_id": "sunrisecafe@okhdfcbank"},
    ).json()
    assert recheck["category_id"] == cat_by_name["Food"]
    assert recheck["confidence_score"] == 0.98

    # 7. Verify endpoint stays honest when no bank statement matches
    verif = client.post(
        "/api/v1/payments/verify-transaction",
        headers=headers,
        json={"upi_transaction_id": d1["upi_transaction_id"]},
    ).json()
    assert verif["is_independently_verified"] is False
    assert len(verif["next_steps"]) >= 1

    # 8. Summary metrics reflect confirmed UPI spend
    summary = client.get("/api/v1/payments/summary", headers=headers).json()
    assert summary["total_upi_expenses"] == 240.0
    assert summary["failed_count"] == 0


def test_failed_callback_blocked_from_saving_and_user_isolation(client: TestClient):
    _, headers_a = _register(client)
    _, headers_b = _register(client)
    cats_a = client.get("/api/v1/categories", headers=headers_a).json()
    travel_id = next(c["id"] for c in cats_a if c["name"] == "Travel" and c["type"] == "EXPENSE")

    prep = client.post(
        "/api/v1/payments/prepare-intent",
        headers=headers_a,
        json={
            "merchant_name": "Rapido Bike",
            "merchant_upi_id": "rapidobike@icici",
            "amount": 95.0,
        },
    ).json()
    tid = prep["upi_transaction_id"]

    # User B MUST NOT access User A's callback or confirmation
    assert client.post(
        "/api/v1/payments/upi-callback",
        headers=headers_b,
        json={"upi_transaction_id": tid, "status": "SUCCESS"},
    ).status_code == 404

    # FAILED callback
    cb = client.post(
        "/api/v1/payments/upi-callback",
        headers=headers_a,
        json={"upi_transaction_id": tid, "raw_response": "Status=FAILURE&responseCode=ZM"},
    ).json()
    assert cb["payment_status"] == "FAILED"

    # Must block saving FAILED payment as expense
    bad_save = client.post(
        "/api/v1/payments/confirm-expense",
        headers=headers_a,
        json={
            "upi_transaction_id": tid,
            "merchant_name": "Rapido Bike",
            "amount": 95.0,
            "category_id": travel_id,
        },
    )
    assert bad_save.status_code == 400


def test_import_screenshot_into_pay_and_track(client: TestClient):
    _, headers = _register(client)
    img = Image.new("RGB", (400, 600), color=(255, 255, 255))
    buf = io.BytesIO()
    img.save(buf, format="PNG")

    res = client.post(
        "/api/v1/payments/import-transaction",
        headers=headers,
        files={"file": ("gpay_rapido.png", buf.getvalue(), "image/png")},
        data={"ocr_text": "Google Pay\nPaid to Rapido Bike\n₹115.00\nUPI Ref 123456789012\n2026-12-27"},
    )
    assert res.status_code == 201, res.text
    utx = res.json()["upi_transaction"]
    assert utx["merchant_name"] == "Rapido"
    assert utx["category_name"] == "Travel"
    assert utx["amount"] == 115.0
    assert utx["detection_source"] == "SCREENSHOT_IMPORT"
    assert utx["verification_status"] == "SCREENSHOT_REVIEWED"
