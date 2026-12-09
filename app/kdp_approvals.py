"""Persistent, fail-closed approval ledger for KDP reserved actions.

The module is deliberately independent of the UI. Server routes and action handlers
can use this store without changing the existing project/task storage format.
"""
from __future__ import annotations

import json
import os
import threading
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

ACTIONS = frozenset({
    "spend", "publish", "schedule", "external_contact",
    "canonical_asset_change", "credentials_or_permissions_change",
    "infrastructure_or_dns_change",
})
STATUSES = frozenset({"pending", "approved", "rejected", "cancelled"})
_LOCK = threading.RLock()


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _default_path() -> Path:
    return Path(os.environ.get("VO_STATUS_DIR", "/data")) / "kdp" / "approvals.json"


class ApprovalLedgerError(ValueError):
    pass


class ApprovalLedger:
    def __init__(self, path: str | os.PathLike | None = None):
        self.path = Path(path) if path is not None else _default_path()

    def _read(self) -> dict[str, Any]:
        try:
            with self.path.open(encoding="utf-8") as handle:
                data = json.load(handle)
        except FileNotFoundError:
            return {"schema_version": 1, "approvals": [], "audit": []}
        except (OSError, json.JSONDecodeError) as exc:
            # Never silently replace a damaged approval history with an empty ledger.
            raise ApprovalLedgerError(f"Approval ledger cannot be read safely: {exc}") from exc
        if not isinstance(data, dict) or data.get("schema_version") != 1:
            raise ApprovalLedgerError("Unsupported or malformed approval ledger.")
        if not isinstance(data.get("approvals"), list) or not isinstance(data.get("audit"), list):
            raise ApprovalLedgerError("Approval ledger has invalid collections.")
        return data

    def _write(self, data: dict[str, Any]) -> None:
        self.path.parent.mkdir(parents=True, exist_ok=True)
        tmp = self.path.with_name(self.path.name + f".tmp-{os.getpid()}-{threading.get_ident()}")
        fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
        try:
            with os.fdopen(fd, "w", encoding="utf-8") as handle:
                json.dump(data, handle, ensure_ascii=False, indent=2)
                handle.write("\n")
                handle.flush()
                os.fsync(handle.fileno())
            os.replace(tmp, self.path)
            try:
                os.chmod(self.path, 0o600)
            except OSError:
                pass
        finally:
            try:
                tmp.unlink()
            except FileNotFoundError:
                pass

    def list(self, status: str | None = None) -> list[dict[str, Any]]:
        with _LOCK:
            rows = self._read()["approvals"]
            return [dict(row) for row in rows if status is None or row.get("status") == status]

    def request(self, *, task_id: str, action: str, scope: str, requested_by: str) -> dict[str, Any]:
        task_id, scope, requested_by = str(task_id).strip(), str(scope).strip(), str(requested_by).strip()
        if not task_id or not scope or not requested_by:
            raise ApprovalLedgerError("task_id, scope and requested_by are required.")
        if action not in ACTIONS:
            raise ApprovalLedgerError(f"Unsupported approval action: {action}")
        with _LOCK:
            data = self._read()
            # Exact duplicate pending requests reuse the existing record.
            for row in data["approvals"]:
                if (row.get("status") == "pending" and row.get("task_id") == task_id
                        and row.get("action") == action and row.get("scope") == scope):
                    return dict(row)
            now = _now()
            row = {
                "approval_id": str(uuid.uuid4()),
                "task_id": task_id,
                "action": action,
                "scope": scope,
                "status": "pending",
                "requested_at": now,
                "requested_by": requested_by,
                "decided_at": None,
                "decided_by": None,
                "decision_note": None,
            }
            data["approvals"].append(row)
            data["audit"].append({"event": "approval.requested", "approval_id": row["approval_id"],
                                  "at": now, "actor": requested_by, "action": action, "scope": scope})
            self._write(data)
            return dict(row)

    def decide(self, approval_id: str, *, status: str, decided_by: str, note: str = "") -> dict[str, Any]:
        if status not in {"approved", "rejected", "cancelled"}:
            raise ApprovalLedgerError("Decision must be approved, rejected or cancelled.")
        decided_by = str(decided_by).strip()
        if not decided_by:
            raise ApprovalLedgerError("decided_by is required.")
        with _LOCK:
            data = self._read()
            row = next((item for item in data["approvals"] if item.get("approval_id") == approval_id), None)
            if row is None:
                raise ApprovalLedgerError("Approval request not found.")
            if row.get("status") != "pending":
                raise ApprovalLedgerError("Only pending requests can receive a decision.")
            now = _now()
            row.update({"status": status, "decided_at": now, "decided_by": decided_by,
                        "decision_note": str(note or "")[:2000]})
            data["audit"].append({"event": f"approval.{status}", "approval_id": approval_id,
                                  "at": now, "actor": decided_by, "note": str(note or "")[:2000]})
            self._write(data)
            return dict(row)

    def is_approved(self, approval_id: str, *, task_id: str, action: str, scope: str) -> bool:
        """Exact-scope check. Any missing, malformed or mismatched record fails closed."""
        try:
            with _LOCK:
                rows = self._read()["approvals"]
            return any(
                row.get("approval_id") == approval_id
                and row.get("task_id") == task_id
                and row.get("action") == action
                and row.get("scope") == scope
                and row.get("status") == "approved"
                and bool(row.get("decided_by"))
                and bool(row.get("decided_at"))
                for row in rows
            )
        except (ApprovalLedgerError, OSError):
            return False
