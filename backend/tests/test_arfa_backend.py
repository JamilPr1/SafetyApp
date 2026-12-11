"""Arfa Safety App backend tests - auth, access control, van flow, group flow, profile, photo."""
import io
import os
import time
import uuid
import pytest
import requests

BASE_URL = os.environ.get("EXPO_PUBLIC_BACKEND_URL", "http://127.0.0.1:8001").rstrip("/")
API = f"{BASE_URL}/api"


def _unique(prefix: str) -> str:
    return f"TEST_{prefix}_{uuid.uuid4().hex[:8]}@arfatest.com"


def register(role: str, email=None, password="Passw0rd!", phone="03001234567", consent=True, name=None):
    email = email or _unique(role)
    body = {"email": email, "password": password, "name": name or f"TEST_{role}",
            "role": role, "phone": phone, "consent": consent}
    r = requests.post(f"{API}/auth/register", json=body, timeout=30)
    return r, email, password


def login(email, password):
    r = requests.post(f"{API}/auth/login", data={"username": email, "password": password}, timeout=30)
    return r


def auth(token):
    return {"Authorization": f"Bearer {token}"}


def pay_jazzcash(token, kind="seat"):
    started = requests.post(f"{API}/billing/jazzcash", json={"kind": kind}, headers=auth(token), timeout=10)
    assert started.status_code == 200, started.text
    done = requests.post(f"{API}/billing/jazzcash/confirm", json={"code": started.json()["code"]}, headers=auth(token), timeout=10)
    assert done.status_code == 200, done.text
    return done


# ------------- auth -------------
class TestAuth:
    def test_register_requires_consent(self):
        r, _, _ = register("parent", consent=False)
        assert r.status_code == 422

    def test_register_min_password(self):
        r = requests.post(f"{API}/auth/register", json={
            "email": _unique("parent"), "password": "short", "name": "X",
            "role": "parent", "phone": "03001234567", "consent": True}, timeout=30)
        assert r.status_code == 422

    def test_register_phone_normalized(self):
        r, email, pw = register("parent", phone="03001234567")
        assert r.status_code == 201, r.text
        token = r.json()["access_token"]
        me = requests.get(f"{API}/auth/me", headers=auth(token), timeout=10)
        assert me.status_code == 200
        assert me.json()["phone"] == "+923001234567"

    def test_duplicate_email_409(self):
        r, email, pw = register("parent")
        assert r.status_code == 201
        r2, _, _ = register("parent", email=email)
        assert r2.status_code == 409

    def test_login_form_fields(self):
        r, email, pw = register("parent")
        assert r.status_code == 201
        lr = login(email.upper(), pw)
        assert lr.status_code == 200
        assert "access_token" in lr.json()

    def test_pilgrim_role_rejected(self):
        r, _, _ = register("pilgrim")
        assert r.status_code == 422

    def test_me_401_without_token(self):
        r = requests.get(f"{API}/auth/me", timeout=10)
        assert r.status_code == 401

    def test_forgot_hides_whether_the_email_exists(self):
        missing = requests.post(f"{API}/auth/forgot", json={"email": _unique("none")}, timeout=30)
        assert missing.status_code == 200
        assert missing.json().get("ok") is True
        assert "code" not in missing.json()
        bad = requests.post(f"{API}/auth/reset", json={"email": _unique("none"), "code": "000000", "password": "Passw0rd!"}, timeout=30)
        assert bad.status_code == 400

    def test_lockout_after_5_wrong(self):
        r, email, pw = register("parent")
        assert r.status_code == 201
        # 5 wrong attempts then expect 429
        last_status = None
        for i in range(5):
            last_status = login(email, "WrongPassword!").status_code
            assert last_status == 401
        r6 = login(email, "WrongPassword!")
        assert r6.status_code == 429


# ------------- access control + van flow -------------
@pytest.fixture(scope="module")
def parent_a():
    r, email, pw = register("parent")
    assert r.status_code == 201
    return {"token": r.json()["access_token"], "id": r.json()["user"]["id"], "email": email, "pw": pw}


@pytest.fixture(scope="module")
def parent_b():
    r, email, pw = register("parent")
    assert r.status_code == 201
    return {"token": r.json()["access_token"], "id": r.json()["user"]["id"], "email": email, "pw": pw}


@pytest.fixture(scope="module")
def driver():
    r, email, pw = register("driver")
    assert r.status_code == 201
    return {"token": r.json()["access_token"], "id": r.json()["user"]["id"], "email": email, "pw": pw}


@pytest.fixture(scope="module")
def viewer():
    r, email, pw = register("parent")  # viewers are parents using invite_code
    assert r.status_code == 201
    return {"token": r.json()["access_token"], "id": r.json()["user"]["id"], "email": email, "pw": pw}


@pytest.fixture(scope="module")
def pilgrim_leader():
    r, email, pw = register("parent")
    assert r.status_code == 201
    return {"token": r.json()["access_token"], "id": r.json()["user"]["id"], "email": email, "pw": pw}


@pytest.fixture(scope="module")
def pilgrim_member():
    r, email, pw = register("parent")
    assert r.status_code == 201
    return {"token": r.json()["access_token"], "id": r.json()["user"]["id"], "email": email, "pw": pw}


class TestVanFlow:
    def test_create_van_requires_parent(self, driver):
        r = requests.post(f"{API}/vans", json={"vehicle_id": "V1"}, headers=auth(driver["token"]), timeout=10)
        assert r.status_code == 403

    def test_full_van_flow(self, parent_a, parent_b, driver, viewer):
        # Parent A creates van
        r = requests.post(f"{API}/vans", json={"vehicle_id": "TEST_Van_A", "plate": "ABC-123", "driver_phone": "03001234567"},
                          headers=auth(parent_a["token"]), timeout=10)
        assert r.status_code == 201, r.text
        van = r.json()
        parent_a["van_id"] = van["id"]
        assert "van_code" in van and "invite_code" in van
        assert van["role"] == "owner"
        van_code = van["van_code"]
        invite_code = van["invite_code"]

        # Parent A adds a child
        r = requests.post(f"{API}/children", json={"name": "TEST_Child1", "age": 7, "van_id": van["id"]},
                          headers=auth(parent_a["token"]), timeout=10)
        assert r.status_code == 201, r.text
        child_id = r.json()["id"]
        parent_a["child_id"] = child_id

        # Parent B cannot read/edit/delete parent A's child -> 404
        r = requests.put(f"{API}/children/{child_id}", json={"name": "Hacked"},
                         headers=auth(parent_b["token"]), timeout=10)
        assert r.status_code == 404
        r = requests.delete(f"{API}/children/{child_id}", headers=auth(parent_b["token"]), timeout=10)
        assert r.status_code == 404

        # Parent B cannot assign a child to parent A's van
        r = requests.post(f"{API}/children", json={"name": "TEST_ChildB", "van_id": van["id"]},
                          headers=auth(parent_b["token"]), timeout=10)
        assert r.status_code == 403

        # Non-driver using van_code -> 403
        r = requests.post(f"{API}/vans/join", json={"code": van_code}, headers=auth(parent_b["token"]), timeout=10)
        assert r.status_code == 403

        # Driver joins with van_code
        r = requests.post(f"{API}/vans/join", json={"code": van_code}, headers=auth(driver["token"]), timeout=10)
        assert r.status_code == 200, r.text
        djoin = r.json()
        assert djoin["role"] == "driver"
        assert "van_code" not in djoin
        assert "invite_code" not in djoin

        # Second driver on same van -> 409
        r2, demail2, dpw2 = register("driver")
        r = requests.post(f"{API}/vans/join", json={"code": van_code}, headers=auth(r2.json()["access_token"]), timeout=10)
        assert r.status_code == 409

        # Viewer joins with invite_code
        r = requests.post(f"{API}/vans/join", json={"code": invite_code}, headers=auth(viewer["token"]), timeout=10)
        assert r.status_code == 200
        vjoin = r.json()
        assert vjoin["role"] == "viewer"
        assert "van_code" not in vjoin
        assert "invite_code" not in vjoin
        assert "driver_phone" not in vjoin

        # Unrelated user gets 404 on van endpoint - using parent_b who hasn't joined
        r = requests.post(f"{API}/vans/{van['id']}/trip/start", headers=auth(parent_b["token"]), timeout=10)
        assert r.status_code == 404

        # Owner cannot start trip (only driver)
        r = requests.post(f"{API}/vans/{van['id']}/trip/start", headers=auth(parent_a["token"]), timeout=10)
        assert r.status_code == 404  # get_van with role filter returns 404

        # Owner sets stops (route)
        stops = [{"name": "Stop1", "time": "08:00", "lat": 24.8607, "lng": 67.0011, "radius": 150},
                 {"name": "Stop2", "time": "08:15", "lat": 24.8650, "lng": 67.0050, "radius": 150}]
        r = requests.put(f"{API}/vans/{van['id']}/stops", json={"stops": stops},
                         headers=auth(parent_a["token"]), timeout=10)
        assert r.status_code == 200
        saved_stops = r.json()["stops"]
        assert len(saved_stops) == 2

        # Location when trip not active -> 409
        r = requests.post(f"{API}/vans/{van['id']}/location",
                         json={"points": [{"lat": 24.8607, "lng": 67.0011}]},
                         headers=auth(driver["token"]), timeout=10)
        assert r.status_code == 409

        # Driver starts trip -> alert trip_started
        r = requests.post(f"{API}/vans/{van['id']}/trip/start", headers=auth(driver["token"]), timeout=10)
        assert r.status_code == 200
        parent_a["van_vehicle_id"] = "TEST_Van_A"

        # ~400m from stop1 (approx). 400m ~ 0.0036 deg
        approach_lat = 24.8607 + 0.0036
        r = requests.post(f"{API}/vans/{van['id']}/location",
                         json={"points": [{"lat": approach_lat, "lng": 67.0011}]},
                         headers=auth(driver["token"]), timeout=10)
        assert r.status_code == 200

        # Point inside radius -> stop_arrived
        r = requests.post(f"{API}/vans/{van['id']}/location",
                         json={"points": [{"lat": 24.8607, "lng": 67.0011}]},
                         headers=auth(driver["token"]), timeout=10)
        assert r.status_code == 200

        # Child status - owner cannot set
        r = requests.post(f"{API}/vans/{van['id']}/children/{child_id}/status", json={"status": "boarded"},
                         headers=auth(parent_a["token"]), timeout=10)
        assert r.status_code == 404  # owner gets 404 because driver role required

        # Driver boards child
        r = requests.post(f"{API}/vans/{van['id']}/children/{child_id}/status", json={"status": "boarded"},
                         headers=auth(driver["token"]), timeout=10)
        assert r.status_code == 200

        # Driver drops child
        r = requests.post(f"{API}/vans/{van['id']}/children/{child_id}/status", json={"status": "dropped"},
                         headers=auth(driver["token"]), timeout=10)
        assert r.status_code == 200

        # End trip
        r = requests.post(f"{API}/vans/{van['id']}/trip/end", headers=auth(driver["token"]), timeout=10)
        assert r.status_code == 200

        # Parent A should see alerts
        r = requests.get(f"{API}/alerts", headers=auth(parent_a["token"]), timeout=10)
        assert r.status_code == 200
        types_a = {a["type"] for a in r.json()["alerts"]}
        assert "trip_started" in types_a
        assert "trip_ended" in types_a
        assert "stop_arrived" in types_a
        assert "child_boarded" in types_a
        assert "child_dropped" in types_a

        # Parent B is NOT a recipient
        r = requests.get(f"{API}/alerts", headers=auth(parent_b["token"]), timeout=10)
        assert r.status_code == 200
        assert len(r.json()["alerts"]) == 0

        # Viewer is a recipient
        r = requests.get(f"{API}/alerts", headers=auth(viewer["token"]), timeout=10)
        assert r.status_code == 200
        assert len(r.json()["alerts"]) > 0


# ------------- group flow -------------
class TestGroupFlow:
    def test_group_full(self, pilgrim_leader, pilgrim_member, parent_a):
        # Umrah is a service on every account, not a separate pilgrim login.
        r = requests.post(f"{API}/groups", json={"name": "TEST_ParentGrp"}, headers=auth(parent_a["token"]), timeout=10)
        assert r.status_code == 201, r.text
        r = requests.post(f"{API}/groups/leave", headers=auth(parent_a["token"]), timeout=10)
        assert r.status_code == 200

        # Leader creates group
        r = requests.post(f"{API}/groups", json={"name": "TEST_Grp"}, headers=auth(pilgrim_leader["token"]), timeout=10)
        assert r.status_code == 201, r.text
        g = r.json()["group"]
        join_code = g["join_code"]
        pilgrim_leader["group_id"] = g["id"]

        # Member joins
        r = requests.post(f"{API}/groups/join", json={"code": join_code}, headers=auth(pilgrim_member["token"]), timeout=10)
        assert r.status_code == 200
        assert len(r.json()["group"]["members"]) == 2

        # Non-leader cannot add itinerary
        r = requests.post(f"{API}/groups/itinerary", json={"day": "Day 1", "time": "09:00", "title": "Tawaf"},
                         headers=auth(pilgrim_member["token"]), timeout=10)
        assert r.status_code == 403

        # Leader adds itinerary
        r = requests.post(f"{API}/groups/itinerary", json={"day": "Day 1", "time": "09:00", "title": "Tawaf"},
                         headers=auth(pilgrim_leader["token"]), timeout=10)
        assert r.status_code == 201

        # Leader adds meeting point
        r = requests.post(f"{API}/groups/meeting-points", json={"name": "Kaaba", "lat": 21.4225, "lng": 39.8262},
                         headers=auth(pilgrim_leader["token"]), timeout=10)
        assert r.status_code == 201

        # Non-leader reading medical -> 403
        r = requests.get(f"{API}/groups/members/{pilgrim_leader['id']}/medical",
                        headers=auth(pilgrim_member["token"]), timeout=10)
        assert r.status_code == 403

        # Leader can read member medical
        r = requests.get(f"{API}/groups/members/{pilgrim_member['id']}/medical",
                        headers=auth(pilgrim_leader["token"]), timeout=10)
        assert r.status_code == 200

        # Location sharing OFF by default: POST /api/location -> 409
        r = requests.post(f"{API}/location", json={"points": [{"lat": 21.4225, "lng": 39.8262}]},
                         headers=auth(pilgrim_member["token"]), timeout=10)
        assert r.status_code == 409

        # Member's location should be null in GET /api/group
        r = requests.get(f"{API}/group", headers=auth(pilgrim_leader["token"]), timeout=10)
        member = [m for m in r.json()["group"]["members"] if m["id"] == pilgrim_member["id"]][0]
        assert member["location"] is None

        # Enable sharing
        r = requests.put(f"{API}/me", json={"share_location": True}, headers=auth(pilgrim_member["token"]), timeout=10)
        assert r.status_code == 200

        # Now location accepted
        r = requests.post(f"{API}/location", json={"points": [{"lat": 21.4225, "lng": 39.8262}]},
                         headers=auth(pilgrim_member["token"]), timeout=10)
        assert r.status_code == 200

        # Visible in group
        r = requests.get(f"{API}/group", headers=auth(pilgrim_leader["token"]), timeout=10)
        member = [m for m in r.json()["group"]["members"] if m["id"] == pilgrim_member["id"]][0]
        assert member["location"] is not None

        # Turn sharing off -> removes location
        r = requests.put(f"{API}/me", json={"share_location": False}, headers=auth(pilgrim_member["token"]), timeout=10)
        assert r.status_code == 200
        r = requests.get(f"{API}/group", headers=auth(pilgrim_leader["token"]), timeout=10)
        member = [m for m in r.json()["group"]["members"] if m["id"] == pilgrim_member["id"]][0]
        assert member["location"] is None

        # SOS type=lost makes location visible + alerts group
        r = requests.post(f"{API}/sos", json={"type": "lost", "lat": 21.4225, "lng": 39.8262},
                         headers=auth(pilgrim_member["token"]), timeout=10)
        assert r.status_code == 200
        r = requests.get(f"{API}/group", headers=auth(pilgrim_leader["token"]), timeout=10)
        member = [m for m in r.json()["group"]["members"] if m["id"] == pilgrim_member["id"]][0]
        assert member["lost_at"] is not None
        assert member["location"] is not None

        # Leader receives lost alert
        r = requests.get(f"{API}/alerts", headers=auth(pilgrim_leader["token"]), timeout=10)
        types = {a["type"] for a in r.json()["alerts"]}
        assert "lost" in types

        # Check-in clears lost
        r = requests.post(f"{API}/checkin", headers=auth(pilgrim_member["token"]), timeout=10)
        assert r.status_code == 200
        r = requests.get(f"{API}/group", headers=auth(pilgrim_leader["token"]), timeout=10)
        member = [m for m in r.json()["group"]["members"] if m["id"] == pilgrim_member["id"]][0]
        assert member["lost_at"] is None

    def test_leader_leaving_deletes_group(self):
        r, e1, p1 = register("parent")
        leader_token = r.json()["access_token"]
        r, e2, p2 = register("driver")
        member_token = r.json()["access_token"]

        r = requests.post(f"{API}/groups", json={"name": "TEST_Leave"}, headers=auth(leader_token), timeout=10)
        code = r.json()["group"]["join_code"]
        r = requests.post(f"{API}/groups/join", json={"code": code}, headers=auth(member_token), timeout=10)
        assert r.status_code == 200

        # Leader leaves -> group deleted
        r = requests.post(f"{API}/groups/leave", headers=auth(leader_token), timeout=10)
        assert r.status_code == 200
        # Member no longer in group
        r = requests.get(f"{API}/group", headers=auth(member_token), timeout=10)
        assert r.json()["group"] is None


# ------------- profile + delete me -------------
class TestProfile:
    def test_emergency_contacts_max_3(self):
        r, email, pw = register("parent")
        token = r.json()["access_token"]
        contacts = [{"name": f"C{i}", "phone": "03001234567"} for i in range(4)]
        r = requests.put(f"{API}/me", json={"emergency_contacts": contacts}, headers=auth(token), timeout=10)
        assert r.status_code == 422

    def test_delete_me_removes_token_and_data(self):
        r, email, pw = register("parent")
        token = r.json()["access_token"]
        # Create a child + van
        rv = requests.post(f"{API}/vans", json={"vehicle_id": "TEST_V"}, headers=auth(token), timeout=10)
        assert rv.status_code == 201
        rc = requests.post(f"{API}/children", json={"name": "TEST_C"}, headers=auth(token), timeout=10)
        assert rc.status_code == 201
        # Delete
        r = requests.delete(f"{API}/me", headers=auth(token), timeout=10)
        assert r.status_code == 200
        # Token no longer works
        r = requests.get(f"{API}/auth/me", headers=auth(token), timeout=10)
        assert r.status_code == 401
        # Login fails (user gone)
        r = login(email, pw)
        assert r.status_code == 401


# ------------- photo -------------
class TestPhoto:
    def test_photo_requires_image(self):
        r, email, pw = register("parent")
        token = r.json()["access_token"]
        rc = requests.post(f"{API}/children", json={"name": "TEST_C"}, headers=auth(token), timeout=10)
        child_id = rc.json()["id"]
        # Non-image upload
        r = requests.post(f"{API}/children/{child_id}/photo",
                         files={"file": ("x.txt", b"hello", "text/plain")},
                         headers=auth(token), timeout=30)
        assert r.status_code == 415

    def test_photo_no_token(self):
        r = requests.post(f"{API}/children/anyid/photo",
                         files={"file": ("x.jpg", b"\xff\xd8\xff", "image/jpeg")}, timeout=30)
        assert r.status_code == 401

    def test_photo_upload_and_download(self):
        r, email, pw = register("parent")
        token = r.json()["access_token"]
        rc = requests.post(f"{API}/children", json={"name": "TEST_C"}, headers=auth(token), timeout=10)
        child_id = rc.json()["id"]
        # Minimal valid 1x1 PNG
        png = bytes.fromhex("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c636000000000050001a5f6459b0000000049454e44ae426082")
        r = requests.post(f"{API}/children/{child_id}/photo",
                         files={"file": ("x.png", png, "image/png")},
                         headers=auth(token), timeout=60)
        if r.status_code in (402, 502):
            pytest.skip(f"Object storage returned {r.status_code}: {r.text[:200]}")
        assert r.status_code == 200, r.text
        photo_url = r.json()["photo_url"]
        assert photo_url
        # GET the photo url
        full = BASE_URL + photo_url if photo_url.startswith("/") else photo_url
        g = requests.get(full, timeout=30)
        assert g.status_code == 200
        assert g.headers.get("Content-Type", "").startswith("image/")


class TestFamilySeatsAndChat:
    def test_fourth_member_needs_a_seat_and_chat_works(self):
        r, _, _ = register("parent")
        assert r.status_code == 201, r.text
        token = r.json()["access_token"]
        van = requests.post(f"{API}/vans", json={"vehicle_id": "TEST_Seats"}, headers=auth(token), timeout=10)
        assert van.status_code == 201, van.text
        van_id = van.json()["id"]
        for i in range(3):
            child = requests.post(f"{API}/children", json={"name": f"TEST_Seat{i}"}, headers=auth(token), timeout=10)
            assert child.status_code == 201, child.text
        blocked = requests.post(f"{API}/children", json={"name": "TEST_SeatExtra"}, headers=auth(token), timeout=10)
        assert blocked.status_code == 402, blocked.text
        seat = pay_jazzcash(token)
        assert seat.json()["seats_allowed"] == 4
        extra = requests.post(f"{API}/children", json={"name": "TEST_SeatExtra"}, headers=auth(token), timeout=10)
        assert extra.status_code == 201, extra.text
        sent = requests.post(f"{API}/messages", json={"scope": "van", "id": van_id, "body": "Driver, the van is ready."},
                             headers=auth(token), timeout=10)
        assert sent.status_code == 201, sent.text
        listed = requests.get(f"{API}/messages", params={"scope": "van", "id": van_id}, headers=auth(token), timeout=10)
        assert listed.status_code == 200
        assert any(m["body"] == "Driver, the van is ready." for m in listed.json()["messages"])
