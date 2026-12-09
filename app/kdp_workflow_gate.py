"""Fail-closed approval gate for reserved actions in KDP workflow tasks."""
from __future__ import annotations

from kdp_approvals import ApprovalLedger, ApprovalLedgerError

RESERVED_ACTIONS = {
    "spend",
    "publish",
    "schedule",
    "external_contact",
    "canonical_asset_change",
    "credentials_or_permissions_change",
    "infrastructure_or_dns_change",
}


def is_kdp_project(project: dict) -> bool:
    tags = project.get("tags") or []
    return "kdp" in tags and "la-pandilla-de-medianoche" in tags


def check_task_gate(project: dict, task: dict, ledger=None) -> tuple[bool, str]:
    """Return (allowed, reason); internal tasks pass, reserved actions require exact approval."""
    if not is_kdp_project(project):
        return True, ""
    action = str(task.get("kdp_reserved_action") or "").strip()
    if not action:
        return True, ""
    if action not in RESERVED_ACTIONS:
        return False, f"Unknown KDP reserved action: {action}"
    approval_id = str(task.get("kdp_approval_id") or "").strip()
    scope = str(task.get("kdp_approval_scope") or "").strip()
    if not approval_id or not scope:
        return False, f"Human approval required for {action}; approval ID and exact scope are missing."
    try:
        approval_ledger = ledger or ApprovalLedger()
        approved = approval_ledger.is_approved(
            approval_id,
            task_id=str(task.get("id") or task.get("task_id") or ""),
            action=action,
            scope=scope,
        )
    except ApprovalLedgerError as exc:
        return False, f"Approval ledger unavailable; action blocked: {exc}"
    if not approved:
        return False, f"Human approval is not valid for {action} with the exact requested scope."
    return True, ""
