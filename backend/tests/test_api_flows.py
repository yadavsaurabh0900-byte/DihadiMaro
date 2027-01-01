import os
import sys
import tempfile
from concurrent.futures import ThreadPoolExecutor
from io import BytesIO
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from PIL import Image

# Isolate test database before importing app
_TMP_DIR = tempfile.mkdtemp(prefix="hadimart_test_")
os.environ["DATABASE_URL"] = f"sqlite:///{Path(_TMP_DIR, 'test.db').as_posix()}"
os.environ["UPLOAD_DIR"] = str(Path(_TMP_DIR, "uploads"))
os.environ["ENV"] = "development"
os.environ["DEV_OTP_ECHO"] = "true"
os.environ["SMTP_HOST"] = ""
os.environ["OTP_RATE_LIMIT_PER_HOUR"] = "100"

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.core.rate_limit import rate_limiter
from app.core.security import hash_secret
from app.db.session import Base, SessionLocal, engine
from app.main import app
from app.models.entities import User
from app.models.enums import UserRole, UserStatus


@pytest.fixture(autouse=True)
def clean_db():
    rate_limiter.reset()
    Base.metadata.drop_all(bind=engine)
    Base.metadata.create_all(bind=engine)
    yield


@pytest.fixture
def client():
    with TestClient(app) as c:
        yield c


def auth_otp(client: TestClient, phone: str, role: str, hirer_type: str | None = None, name: str = "Test User") -> dict:
    email = f"user_{phone}@example.com"
    r = client.post("/api/v1/auth/otp/request", json={"identifier": email, "intended_role": role})
    assert r.status_code == 200, r.text
    data = r.json()
    payload = {
        "challenge_id": data["challenge_id"],
        "identifier": email,
        "code": data["dev_otp"],
        "role": role,
        "display_name": name,
        "service_area": "Sector 22, Noida",
    }
    if hirer_type:
        payload["hirer_type"] = hirer_type
    vr = client.post("/api/v1/auth/otp/verify", json=payload)
    assert vr.status_code == 200, vr.text
    token = vr.json()["access_token"]
    # Save optional contact phone so confirmation reveal tests still verify phone sharing
    ep = "/api/v1/me" if role == "WORKER" else "/api/v1/hirer-profile"
    pr = client.patch(ep, headers={"Authorization": f"Bearer {token}"}, json={"phone": phone})
    assert pr.status_code == 200, pr.text
    me = client.get("/api/v1/me", headers={"Authorization": f"Bearer {token}"}).json()
    return {"headers": {"Authorization": f"Bearer {token}"}, "user": me}


def _headers(sess: dict) -> dict:
    return sess["headers"]


def test_admin_blocked_from_public_registration(client: TestClient):
    r = client.post("/api/v1/auth/otp/request", json={"phone": "9876543210", "intended_role": "ADMIN"})
    assert r.status_code == 422


def test_individual_bhaav_lagao_and_location_privacy_end_to_end(client: TestClient):
    hirer = auth_otp(client, "9810000001", "HIRER", "INDIVIDUAL", "Rajesh Home")
    worker = auth_otp(client, "9810000002", "WORKER", name="Ramesh Painter")

    # Post 7-field individual job
    jr = client.post(
        "/api/v1/jobs",
        headers=_headers(hirer),
        json={
            "title": "Wall painting 1 room",
            "description": "Paint one bedroom with white emulsion. Paint and brushes provided.",
            "workers_required": 1,
            "duration_value": 2,
            "duration_unit": "DAYS",
            "wage_per_day": 700,
            "approximate_area": "Sector 22, Noida",
            "exact_address": "House 99-SECRET, Lane 4, Sector 22, Noida",
            "lat": 28.5844,
            "lng": 77.3411,
        },
    )
    assert jr.status_code == 201, jr.text
    job_id = jr.json()["id"]

    # Feed hides exact_address!
    feed = client.get("/api/v1/jobs/nearby", headers=_headers(worker))
    assert feed.status_code == 200
    assert feed.json()["total"] == 1
    card = feed.json()["items"][0]
    assert "exact_address" not in card
    assert "99-SECRET" not in str(card)
    assert card["bhaav_lagao_enabled"] is True

    # Worker applies
    ar = client.post(f"/api/v1/jobs/{job_id}/applications", headers=_headers(worker))
    assert ar.status_code == 201
    app_id = ar.json()["id"]

    # Duplicate application prevented
    dup = client.post(f"/api/v1/jobs/{job_id}/applications", headers=_headers(worker))
    assert dup.status_code == 409
    assert dup.json()["error"]["code"] == "DUPLICATE_APPLICATION"

    # Worker sends Bhaav Lagao: ₹750/day + Chai + Vimal + Cigarette
    co = client.post(
        f"/api/v1/applications/{app_id}/counteroffers",
        headers=_headers(worker),
        json={"requested_wage": 750, "extras": ["CHAI", "VIMAL", "CIGARETTE"]},
    )
    assert co.status_code == 201, co.text
    co_id = co.json()["id"]

    # Second active counteroffer blocked
    co2 = client.post(
        f"/api/v1/applications/{app_id}/counteroffers",
        headers=_headers(worker),
        json={"requested_wage": 760, "extras": []},
    )
    assert co2.status_code == 409

    # Hirer sees worker's contact phone on application to discuss on call
    inbox = client.get(f"/api/v1/hirer/jobs/{job_id}/applications", headers=_headers(hirer))
    assert inbox.status_code == 200
    assert inbox.json()["items"][0]["worker"]["phone"] == "+919810000002"

    # Hirer accepts counteroffer -> AWAITING_WORKER_CONFIRM (exact address STILL hidden!)
    acc = client.post(f"/api/v1/counteroffers/{co_id}/accept", headers=_headers(hirer))
    assert acc.status_code == 200
    booking_id = acc.json()["booking_id"]
    pre_bk = client.get(f"/api/v1/bookings/{booking_id}", headers=_headers(worker))
    assert pre_bk.json()["status"] == "AWAITING_WORKER_CONFIRM"
    assert pre_bk.json()["exact_address"] is None
    assert pre_bk.json()["hirer"]["phone"] is None

    # Worker confirms final terms -> CONFIRMED & exact address + phone revealed!
    conf = client.post(f"/api/v1/bookings/{booking_id}/confirm-terms", headers=_headers(worker))
    assert conf.status_code == 200
    bk = conf.json()
    assert bk["status"] == "CONFIRMED"
    assert bk["final_wage"] == 750
    assert bk["exact_address"] == "House 99-SECRET, Lane 4, Sector 22, Noida"
    assert bk["hirer"]["phone"] == "+919810000001"
    assert bk["worker"]["phone"] == "+919810000002"

    # Both complete -> unlocks ratings
    assert client.post(f"/api/v1/bookings/{booking_id}/reviews", headers=_headers(hirer), json={"rating": 5}).status_code == 409
    client.post(f"/api/v1/bookings/{booking_id}/complete", headers=_headers(worker))
    comp = client.post(f"/api/v1/bookings/{booking_id}/complete", headers=_headers(hirer))
    assert comp.json()["status"] == "COMPLETED"

    # Two-way rating + duplicate prevention + 'New worker' threshold
    rev1 = client.post(
        f"/api/v1/bookings/{booking_id}/reviews",
        headers=_headers(hirer),
        json={"rating": 5, "tags": ["Punctuality", "Work Quality"], "comment": "Great work"},
    )
    assert rev1.status_code == 201
    assert client.post(
        f"/api/v1/bookings/{booking_id}/reviews",
        headers=_headers(hirer),
        json={"rating": 4},
    ).status_code == 409

    summary = client.get(f"/api/v1/workers/{worker['user']['id']}/reviews", headers=_headers(hirer)).json()["summary"]
    assert summary["is_new"] is False
    assert summary["average_rating"] == 5.0
    assert summary["rounded_rating"] == 5
    assert summary["display_label"] == "5 Star Worker"

    # Fetch, edit (within 24h), and delete own review
    my_rev = client.get(f"/api/v1/bookings/{booking_id}/my-review", headers=_headers(hirer))
    assert my_rev.status_code == 200
    assert my_rev.json()["comment"] == "Great work"
    assert my_rev.json()["can_edit"] is True

    # Other party cannot read/edit/delete someone else's review
    assert client.get(f"/api/v1/bookings/{booking_id}/my-review", headers=_headers(worker)).status_code == 404

    edited = client.patch(
        f"/api/v1/bookings/{booking_id}/reviews",
        headers=_headers(hirer),
        json={"rating": 4, "tags": ["Punctuality"], "comment": "Good work"},
    )
    assert edited.status_code == 200
    assert edited.json()["rating"] == 4
    assert edited.json()["comment"] == "Good work"
    summary_after_edit = client.get(f"/api/v1/workers/{worker['user']['id']}/reviews", headers=_headers(hirer)).json()["summary"]
    assert summary_after_edit["average_rating"] == 4.0
    assert summary_after_edit["rounded_rating"] == 4

    deleted = client.delete(f"/api/v1/bookings/{booking_id}/reviews", headers=_headers(hirer))
    assert deleted.status_code == 200
    assert deleted.json()["deleted"] is True
    summary_after_del = client.get(f"/api/v1/workers/{worker['user']['id']}/reviews", headers=_headers(hirer)).json()["summary"]
    assert summary_after_del["is_new"] is True
    assert summary_after_del["review_count"] == 0


def test_contractor_no_bargaining_and_zero_overbooking(client: TestClient):
    contractor = auth_otp(client, "9820000001", "HIRER", "CONTRACTOR", "Ganesh Builders")
    w1 = auth_otp(client, "9820000011", "WORKER", name="Worker 1")
    w2 = auth_otp(client, "9820000012", "WORKER", name="Worker 2")
    w3 = auth_otp(client, "9820000013", "WORKER", name="Worker 3")

    jr = client.post(
        "/api/v1/jobs",
        headers=_headers(contractor),
        json={
            "title": "Brickwork urgent",
            "description": "Concrete and brick wall site work. Helmet provided.",
            "workers_required": 2,
            "duration_value": 5,
            "duration_unit": "DAYS",
            "wage_per_day": 800,
            "approximate_area": "Sector 62, Noida",
            "exact_address": "Plot 42, Sector 62, Noida",
        },
    )
    assert jr.status_code == 201
    job_id = jr.json()["id"]
    # Note: 2 workers is Individual; 6+ workers is Contractor (tested in test_unified_email_login_group_apply_and_work_sync)
    assert jr.json()["bhaav_lagao_enabled"] is True

    app_ids = []
    for w in (w1, w2, w3):
        ar = client.post(f"/api/v1/jobs/{job_id}/applications", headers=_headers(w))
        assert ar.status_code == 201
        app_ids.append(ar.json()["id"])

    # Verify concurrent accept of 3 applications for only 2 positions -> STRICTLY 2 succeed!
    def do_accept(aid: str) -> int:
        with TestClient(app) as tc:
            return tc.post(f"/api/v1/applications/{aid}/accept", headers=_headers(contractor)).status_code

    with ThreadPoolExecutor(max_workers=3) as pool:
        codes = list(pool.map(do_accept, app_ids))

    assert codes.count(200) == 2, f"Expected 2 accepts, got {codes}"
    assert codes.count(409) == 1, f"Expected 1 conflict, got {codes}"

    detail = client.get(f"/api/v1/jobs/{job_id}", headers=_headers(contractor)).json()
    assert detail["positions_remaining"] == 0
    assert detail["status"] == "CLOSED"


def test_unified_email_login_group_apply_and_work_sync(client: TestClient):
    # Unified Email OTP login in single identifier box
    r = client.post("/api/v1/auth/otp/request", json={"identifier": "newhirer@example.com", "intended_role": "HIRER"})
    assert r.status_code == 200
    vr = client.post(
        "/api/v1/auth/otp/verify",
        json={
            "challenge_id": r.json()["challenge_id"],
            "identifier": "newhirer@example.com",
            "code": r.json()["dev_otp"],
            "role": "HIRER",
            "display_name": "Email Hirer",
            "service_area": "Sector 18, Noida",
        },
    )
    assert vr.status_code == 200
    hirer_hdr = {"Authorization": f"Bearer {vr.json()['access_token']}"}
    worker = auth_otp(client, "9870000001", "WORKER", name="Group Lead")

    # Job needing 6 workers -> auto-classified as CONTRACTOR (>5)!
    jr = client.post(
        "/api/v1/jobs",
        headers=hirer_hdr,
        json={
            "title": "Site digging 6 workers",
            "description": "Digging trench for water pipeline at commercial plot.",
            "workers_required": 6,
            "duration_value": 2,
            "duration_unit": "DAYS",
            "wage_per_day": 800,
            "approximate_area": "Sector 18, Noida",
            "exact_address": "Plot 9, Sector 18, Noida",
        },
    )
    assert jr.status_code == 201
    assert jr.json()["hirer_type"] == "CONTRACTOR"
    assert jr.json()["bhaav_lagao_enabled"] is False
    job_id = jr.json()["id"]

    # Worker brings 5 friends along (group_size = 6) -> reserves all 6 positions -> auto-CLOSED!
    ar = client.post(f"/api/v1/jobs/{job_id}/applications", headers=_headers(worker), json={"group_size": 6})
    assert ar.status_code == 201
    # Contractor (>5 workers) strictly blocks Bhaav Lagao!
    co_blk = client.post(
        f"/api/v1/applications/{ar.json()['id']}/counteroffers",
        headers=_headers(worker),
        json={"requested_wage": 850, "extras": ["CHAI"]},
    )
    assert co_blk.status_code == 403
    acc = client.post(f"/api/v1/applications/{ar.json()['id']}/accept", headers=hirer_hdr)
    assert acc.status_code == 200
    bk_id = acc.json()["booking_id"]

    job_after = client.get(f"/api/v1/jobs/{job_id}", headers=hirer_hdr).json()
    assert job_after["positions_remaining"] == 0
    assert job_after["status"] == "CLOSED"

    # Blinkit-style Work Sync: Start OTP + Completion PIN anti-cheat handshake
    hirer_bk = client.get(f"/api/v1/bookings/{bk_id}", headers=hirer_hdr).json()
    start_code = hirer_bk["start_code"]
    comp_code = hirer_bk["completion_code"]
    assert start_code and comp_code

    # Wrong start code rejected
    bad_start = client.post(f"/api/v1/bookings/{bk_id}/start", headers=_headers(worker), json={"code": "0000"})
    assert bad_start.status_code == 400

    # Valid start code -> IN_PROGRESS
    ok_start = client.post(f"/api/v1/bookings/{bk_id}/start", headers=_headers(worker), json={"code": start_code})
    assert ok_start.status_code == 200
    assert ok_start.json()["status"] == "IN_PROGRESS"

    # Worker requests completion -> COMPLETION_REQUESTED
    req_c = client.post(f"/api/v1/bookings/{bk_id}/request-complete", headers=_headers(worker))
    assert req_c.status_code == 200
    assert req_c.json()["status"] == "COMPLETION_REQUESTED"

    # Worker enters Hirer's Completion PIN -> COMPLETED!
    done = client.post(f"/api/v1/bookings/{bk_id}/complete", headers=_headers(worker), json={"code": comp_code})
    assert done.status_code == 200
    assert done.json()["status"] == "COMPLETED"


def test_job_edit_never_changes_confirmed_wage_and_notifies_unconfirmed(client: TestClient):
    hirer = auth_otp(client, "9830000001", "HIRER", "CONTRACTOR", "Metro Site")
    w_conf = auth_otp(client, "9830000002", "WORKER", name="Confirmed Worker")
    w_pend = auth_otp(client, "9830000003", "WORKER", name="Pending Worker")

    job_id = client.post(
        "/api/v1/jobs",
        headers=_headers(hirer),
        json={
            "title": "Loading steel rods",
            "description": "Careful loading of TMT bars into truck with crane helper.",
            "workers_required": 3,
            "duration_value": 1,
            "duration_unit": "DAYS",
            "wage_per_day": 700,
            "approximate_area": "Noida",
            "exact_address": "Depot 9, Noida",
        },
    ).json()["id"]

    a1 = client.post(f"/api/v1/jobs/{job_id}/applications", headers=_headers(w_conf)).json()["id"]
    client.post(f"/api/v1/jobs/{job_id}/applications", headers=_headers(w_pend))
    acc = client.post(f"/api/v1/applications/{a1}/accept", headers=_headers(hirer)).json()
    bk_id = acc["booking_id"]

    # Contractor revises offered wage from 700 -> 800
    patch = client.patch(f"/api/v1/jobs/{job_id}", headers=_headers(hirer), json={"wage_per_day": 800})
    assert patch.status_code == 200
    assert patch.json()["version"] == 2

    # Confirmed booking wage stays ₹700!
    bk = client.get(f"/api/v1/bookings/{bk_id}", headers=_headers(w_conf)).json()
    assert bk["final_wage"] == 700

    # Pending worker got notified of wage change
    notifs = client.get("/api/v1/me/notifications", headers=_headers(w_pend)).json()["items"]
    assert any(n["type"] == "JOB_TERMS_UPDATED" for n in notifs)


def test_image_upload_strips_exif_and_rejects_non_image(client: TestClient):
    user = auth_otp(client, "9840000001", "HIRER", "INDIVIDUAL", "Photo Hirer")

    bad = client.post(
        "/api/v1/media/upload",
        headers=_headers(user),
        files={"file": ("script.exe", b"MZ-not-an-image", "application/octet-stream")},
    )
    assert bad.status_code == 400

    img = Image.new("RGB", (200, 200), color=(20, 120, 100))
    buf = BytesIO()
    img.save(buf, format="JPEG")
    good = client.post(
        "/api/v1/media/upload",
        headers=_headers(user),
        files={"file": ("site.jpg", buf.getvalue(), "image/jpeg")},
    )
    assert good.status_code == 200
    assert good.json()["exif_stripped"] is True


def test_safety_block_and_admin_moderation_audit_log(client: TestClient):
    db = SessionLocal()
    admin_user = User(
        phone="+919999990099",
        phone_verified=True,
        role=UserRole.ADMIN,
        status=UserStatus.ACTIVE,
        password_hash=hash_secret("AdminSecret123"),
    )
    db.add(admin_user)
    db.commit()
    db.close()

    hirer = auth_otp(client, "9850000001", "HIRER", "INDIVIDUAL", "Hirer A")
    worker = auth_otp(client, "9850000002", "WORKER", name="Worker B")
    job_id = client.post(
        "/api/v1/jobs",
        headers=_headers(hirer),
        json={
            "title": "Garden clearing",
            "description": "Clear dry leaves and trim hedges in backyard.",
            "workers_required": 1,
            "duration_value": 1,
            "duration_unit": "DAYS",
            "wage_per_day": 550,
            "approximate_area": "Sector 15, Noida",
            "exact_address": "House 1, Sector 15",
        },
    ).json()["id"]

    # Block hides jobs immediately
    client.post("/api/v1/blocks", headers=_headers(worker), json={"blocked_user_id": hirer["user"]["id"]})
    assert client.get("/api/v1/jobs/nearby", headers=_headers(worker)).json()["total"] == 0

    # Admin login + report moderation + access-logged search
    rep_id = client.post(
        "/api/v1/reports",
        headers=_headers(worker),
        json={"target_type": "JOB", "target_id": job_id, "reason": "Misleading listing"},
    ).json()["id"]

    adm_login = client.post("/api/v1/auth/admin/login", json={"phone": "9999990099", "password": "AdminSecret123"})
    assert adm_login.status_code == 200
    adm_hdr = {"Authorization": f"Bearer {adm_login.json()['access_token']}"}

    assert client.get("/api/v1/admin/users?q=9850000001", headers=adm_hdr).status_code == 200
    assert client.post(
        f"/api/v1/admin/reports/{rep_id}/resolve",
        headers=adm_hdr,
        json={"status": "RESOLVED", "admin_action": "Reviewed and hidden listing"},
    ).status_code == 200
    assert client.post(
        f"/api/v1/admin/jobs/{job_id}/hide",
        headers=adm_hdr,
        json={"reason": "Misleading listing"},
    ).status_code == 200

    logs = client.get("/api/v1/admin/audit-logs", headers=adm_hdr).json()["items"]
    actions = {l["action"] for l in logs}
    assert "ADMIN_SEARCH_USERS" in actions
    assert "REPORT_MODERATED" in actions
    assert "JOB_HIDDEN" in actions


def test_hirer_counteroffer_email_verify_and_xss_sanitization(client: TestClient):
    hirer = auth_otp(client, "9860000001", "HIRER", "INDIVIDUAL", "<b>Raju</b> Home")
    worker = auth_otp(client, "9860000002", "WORKER", name="Mohan")

    # Verify hirer email
    er = client.post("/api/v1/hirer-profile/verify-email/request", headers=_headers(hirer), json={"email": "raju@example.com"})
    assert er.status_code == 200
    ec = client.post(
        "/api/v1/hirer-profile/verify-email/confirm",
        headers=_headers(hirer),
        json={"email": "raju@example.com", "code": er.json()["dev_code"]},
    )
    assert ec.status_code == 200
    assert ec.json()["hirer_profile"]["email_verified"] is True

    # XSS tags stripped from job title & preferred_region saved
    jr = client.post(
        "/api/v1/jobs",
        headers=_headers(hirer),
        json={
            "title": "<script>alert(1)</script>Roof repair",
            "description": "Fix roof leak and apply waterproof cement coat.",
            "workers_required": 1,
            "duration_value": 1,
            "duration_unit": "DAYS",
            "wage_per_day": 700,
            "preferred_region": "Bihari",
            "approximate_area": "Noida",
            "exact_address": "House 7, Noida",
        },
    )
    assert jr.status_code == 201
    assert "<script>" not in jr.json()["title"]
    assert jr.json()["preferred_region"] == "Bihari"

    # Worker applies -> Individual Hirer sends counter-offer (₹750 + Chai)
    app_id = client.post(f"/api/v1/jobs/{jr.json()['id']}/applications", headers=_headers(worker)).json()["id"]
    hc = client.post(
        f"/api/v1/applications/{app_id}/hirer-counteroffer",
        headers=_headers(hirer),
        json={"offered_wage": 750, "extras": ["CHAI"]},
    )
    assert hc.status_code == 201
    assert hc.json()["booking_status"] == "AWAITING_WORKER_CONFIRM"

