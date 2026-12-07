"""QA DEF-04: sending the same photos twice must send the same Idempotency-Key, so a retry after a
timeout does not start a second GPU job. A deliberate retry must get a new key."""
import base64

from backend_tryon import api_router as r

JPEG = "data:image/jpeg;base64," + base64.b64encode(b"\xff\xd8\xff\xe0" + b"0" * 64).decode()
PHOTOS = {"front": JPEG, "back": JPEG, "left": JPEG, "right": JPEG}


def _submit(monkeypatch, tmp_path, **kwargs):
    seen = []
    monkeypatch.setattr(r, "_ml1_request", lambda _m, _p, _b, _c, headers: seen.append(headers["Idempotency-Key"]) or (202, b'{"job_id": "j"}'))
    monkeypatch.setattr(r, "_write_build_state", lambda *_a: None)
    r.submit_ml1_build("user_test", 170.0, PHOTOS, **kwargs)
    return seen[0]


def test_same_photos_give_the_same_key(monkeypatch, tmp_path):
    assert _submit(monkeypatch, tmp_path) == _submit(monkeypatch, tmp_path)


def test_a_deliberate_retry_gets_a_new_key(monkeypatch, tmp_path):
    assert _submit(monkeypatch, tmp_path, fresh=True) != _submit(monkeypatch, tmp_path, fresh=True)
