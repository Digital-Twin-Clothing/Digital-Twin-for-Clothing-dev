"""New photos (or Rebuild) must start a new build even while an older one is running."""
from backend_tryon import api_router as r


class _Req:
    avatar_id = "user_test"
    height_cm = 170.0
    photos = {"front": "x", "back": "x", "left": "x", "right": "x"}

    def __init__(self, retry):
        self.retry = retry


def _run(monkeypatch, state, retry):
    calls = []
    monkeypatch.setattr(r, "ml1_api_url", lambda: "http://worker")
    monkeypatch.setattr(r, "_read_build_state", lambda _id: state)
    monkeypatch.setattr(r, "check_ml1_build", lambda _id: calls.append("check") or {"build_status": "processing"})
    monkeypatch.setattr(r, "submit_ml1_build", lambda *_a: calls.append("submit") or {"build_status": "queued"})
    r.reconstruct_user_avatar(_Req(retry))
    return calls


def test_running_build_is_followed_without_retry(monkeypatch):
    assert _run(monkeypatch, {"build_status": "processing"}, retry=False) == ["check"]


def test_running_build_is_replaced_with_retry(monkeypatch):
    assert _run(monkeypatch, {"build_status": "processing"}, retry=True) == ["submit"]
    assert _run(monkeypatch, {"build_status": "queued"}, retry=True) == ["submit"]


def test_finished_build_restarts_with_retry(monkeypatch):
    assert _run(monkeypatch, {"build_status": "ready"}, retry=True) == ["submit"]


def test_failed_build_only_restarts_with_retry(monkeypatch):
    assert _run(monkeypatch, {"build_status": "failed"}, retry=False) == []
    assert _run(monkeypatch, {"build_status": "failed"}, retry=True) == ["submit"]
