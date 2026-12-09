"""HTTP adapter for the KDP approval ledger.

All routes require an authenticated office manager. Agent tokens cannot read or
decide approvals. Requests are attributed to the manager session; agent-originated
requests can be added later once the runtime exposes a verified agent identity.
"""
from __future__ import annotations

import json
from urllib.parse import parse_qs

from kdp_approvals import ApprovalLedger, ApprovalLedgerError


def owner_access_allowed(access) -> bool:
    """Require a human session or trusted loopback, not merely an open installation."""
    return bool(
        access
        and access.authenticated
        and access.can_manage
        and not access.as_agent
        and (getattr(access, "via_session", False) or getattr(access, "via_loopback", False))
    )


def dispatch(handler, method: str, path: str, query: str = "") -> bool:
    if not path.startswith("/api/kdp/approvals"):
        return False

    access = handler._vo_access()
    if not owner_access_allowed(access):
        handler._send_json({"ok": False, "error": "forbidden",
                            "message": "KDP approvals are restricted to the authenticated office owner."}, 403)
        return True

    ledger = ApprovalLedger()
    if method == "GET" and path == "/api/kdp/approvals":
        params = parse_qs(query or "")
        status = (params.get("status") or [None])[0]
        if status is not None and status not in {"pending", "approved", "rejected", "cancelled"}:
            handler._send_json({"ok": False, "error": "invalid_status"}, 400)
            return True
        try:
            rows = ledger.list(status=status)
        except ApprovalLedgerError as exc:
            handler._send_json({"ok": False, "error": "ledger_unavailable", "message": str(exc)}, 503)
            return True
        handler._send_json({"ok": True, "approvals": rows})
        return True

    if method == "POST" and path == "/api/kdp/approvals/request":
        body = handler._read_json_body(max_bytes=16384)
        if not isinstance(body, dict):
            handler._send_json({"ok": False, "error": "invalid_body"}, 400)
            return True
        try:
            row = ledger.request(
                task_id=body.get("task_id", ""),
                action=body.get("action", ""),
                scope=body.get("scope", ""),
                requested_by="office-owner",
            )
        except ApprovalLedgerError as exc:
            handler._send_json({"ok": False, "error": "invalid_request", "message": str(exc)}, 400)
            return True
        handler._send_json({"ok": True, "approval": row}, 201)
        return True

    if method == "POST" and path.startswith("/api/kdp/approvals/") and path.endswith("/decision"):
        approval_id = path[len("/api/kdp/approvals/"):-len("/decision")].strip("/")
        if not approval_id or "/" in approval_id:
            handler._send_json({"ok": False, "error": "invalid_approval_id"}, 400)
            return True
        body = handler._read_json_body(max_bytes=8192)
        if not isinstance(body, dict):
            handler._send_json({"ok": False, "error": "invalid_body"}, 400)
            return True
        try:
            row = ledger.decide(
                approval_id,
                status=body.get("status", ""),
                decided_by="office-owner",
                note=body.get("note", ""),
            )
        except ApprovalLedgerError as exc:
            handler._send_json({"ok": False, "error": "invalid_decision", "message": str(exc)}, 400)
            return True
        handler._send_json({"ok": True, "approval": row})
        return True

    handler._send_json({"ok": False, "error": "not_found"}, 404)
    return True
