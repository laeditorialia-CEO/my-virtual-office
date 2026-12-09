"""Deterministic governance and scheduling primitives for the Virtual Office Director.

This module does not call an AI provider or execute external actions. It validates plans,
selects dependency-ready work, enforces approval gates, and propagates cancellation.
Provider execution remains the responsibility of the existing provider layer.
"""
from __future__ import annotations

from collections import defaultdict, deque
from copy import deepcopy

TERMINAL = {"completed", "failed", "cancelled"}
SCHEDULABLE = {"queued", "ready"}
SENSITIVE_ACTIONS = {"spend", "publish", "external_commitment", "other_sensitive"}


class PlanError(ValueError):
    """Raised when an execution plan is incomplete or unsafe."""


def _task_id(value):
    return str(value or "").strip()


def validate_plan(plan):
    """Return a normalized defensive copy or raise PlanError.

    Expected shape: {"objective": str, "tasks": [{"id", "title",
    "assignee", "depends_on": [], "action_type": optional str}]}.
    """
    if not isinstance(plan, dict):
        raise PlanError("Plan must be an object.")
    objective = str(plan.get("objective") or "").strip()
    if not objective:
        raise PlanError("Objective is required.")
    raw_tasks = plan.get("tasks")
    if not isinstance(raw_tasks, list) or not raw_tasks:
        raise PlanError("At least one task is required.")

    tasks = []
    by_id = {}
    for raw in raw_tasks:
        if not isinstance(raw, dict):
            raise PlanError("Every task must be an object.")
        task = deepcopy(raw)
        task_id = _task_id(task.get("id"))
        title = str(task.get("title") or "").strip()
        if not task_id or not title:
            raise PlanError("Every task needs a non-empty id and title.")
        if task_id in by_id:
            raise PlanError("Task ids must be unique.")
        deps = task.get("depends_on", [])
        if not isinstance(deps, list):
            raise PlanError(f"Dependencies for {task_id} must be a list.")
        deps = [_task_id(dep) for dep in deps]
        if any(not dep for dep in deps) or len(set(deps)) != len(deps):
            raise PlanError(f"Dependencies for {task_id} contain an empty or duplicate id.")
        action_type = str(task.get("action_type") or "").strip().lower()
        if action_type and action_type not in SENSITIVE_ACTIONS:
            raise PlanError(f"Unknown action_type for {task_id}.")
        task.update({
            "id": task_id,
            "title": title,
            "depends_on": deps,
            "status": str(task.get("status") or "queued").lower(),
            "approval_required": bool(action_type),
            "action_type": action_type or None,
        })
        if task["status"] not in {
            "queued", "ready", "in_progress", "blocked", "review",
            "awaiting_approval", "completed", "failed", "cancelled",
        }:
            raise PlanError(f"Unknown status for {task_id}.")
        if action_type and task["status"] not in TERMINAL:
            task["status"] = "awaiting_approval"
        by_id[task_id] = task
        tasks.append(task)

    for task in tasks:
        for dep in task["depends_on"]:
            if dep not in by_id:
                raise PlanError(f"Task {task['id']} depends on unknown task {dep}.")
            if dep == task["id"]:
                raise PlanError(f"Task {task['id']} cannot depend on itself.")

    # Kahn's algorithm detects cycles without recursion limits.
    indegree = {task_id: 0 for task_id in by_id}
    outgoing = defaultdict(list)
    for task in tasks:
        for dep in task["depends_on"]:
            indegree[task["id"]] += 1
            outgoing[dep].append(task["id"])
    queue = deque(task_id for task_id, degree in indegree.items() if degree == 0)
    visited = 0
    while queue:
        current = queue.popleft()
        visited += 1
        for child in outgoing[current]:
            indegree[child] -= 1
            if indegree[child] == 0:
                queue.append(child)
    if visited != len(by_id):
        raise PlanError("Task dependencies contain a cycle.")

    return {"objective": objective, "tasks": tasks}


def ready_tasks(tasks):
    """Return queued/ready tasks whose dependencies are all completed.

    Approval-gated tasks are deliberately never auto-released.
    """
    if not isinstance(tasks, list):
        raise PlanError("Tasks must be a list.")
    by_id = {_task_id(t.get("id")): t for t in tasks if isinstance(t, dict) and _task_id(t.get("id"))}
    ready = []
    for task in tasks:
        if not isinstance(task, dict) or task.get("status", "queued") not in SCHEDULABLE:
            continue
        if (task.get("approval_required") or task.get("action_type")) and task.get("approval_status") != "approved":
            continue
        deps = task.get("depends_on", [])
        if not isinstance(deps, list):
            continue
        if all(by_id.get(_task_id(dep), {}).get("status") == "completed" for dep in deps):
            ready.append(task)
    return ready


def resolve_approval(task, decision, note=""):
    """Apply one explicit approval decision to a single gated task."""
    if not isinstance(task, dict) or not (task.get("approval_required") or task.get("action_type")):
        raise PlanError("Task does not require approval.")
    # An approval is a one-shot decision for a task that is still waiting.
    # Never allow a late/replayed approval to resurrect cancelled or terminal work.
    if str(task.get("status") or "").lower() != "awaiting_approval":
        raise PlanError("Task is not awaiting approval.")
    if task.get("approval_status") in {"approved", "rejected"}:
        raise PlanError("Task approval has already been resolved.")
    decision = str(decision or "").strip().lower()
    if decision not in {"approved", "rejected"}:
        raise PlanError("Decision must be approved or rejected.")
    updated = deepcopy(task)
    updated["approval_status"] = decision
    updated["approval_note"] = str(note or "")[:2000]
    updated["status"] = "queued" if decision == "approved" else "cancelled"
    return updated


def cancel_tree(tasks, root_task_id):
    """Return a copied task list with the root and all queued descendants cancelled.

    Running descendants are marked cancellation_requested; terminal tasks stay untouched.
    Dependency-linked successors are also stopped so they cannot run on cancelled inputs.
    """
    if not isinstance(tasks, list):
        raise PlanError("Tasks must be a list.")
    copied = deepcopy(tasks)
    by_id = {_task_id(t.get("id")): t for t in copied if isinstance(t, dict) and _task_id(t.get("id"))}
    root = _task_id(root_task_id)
    if root not in by_id:
        raise PlanError("Root task was not found.")

    affected = {root}
    changed = True
    while changed:
        changed = False
        for task in copied:
            if not isinstance(task, dict):
                continue
            tid = _task_id(task.get("id"))
            parent = _task_id(task.get("parent_task_id"))
            deps = task.get("depends_on", [])
            depends_on_affected = isinstance(deps, list) and any(_task_id(dep) in affected for dep in deps)
            if tid not in affected and (parent in affected or depends_on_affected):
                affected.add(tid)
                changed = True

    for tid in affected:
        task = by_id[tid]
        status = str(task.get("status") or "queued").lower()
        if status in TERMINAL:
            continue
        if status == "in_progress":
            task["cancellation_requested"] = True
        else:
            task["status"] = "cancelled"
    return copied

def project_to_plan(project):
    """Adapt one existing Virtual Office project into a validated Director plan.

    This is deliberately read-only: it does not rewrite project tasks or start
    the existing workflow. Existing column names are translated to scheduler
    states; optional dependency/action metadata is read only when explicitly
    present on a task.
    """
    if not isinstance(project, dict):
        raise PlanError("Project must be an object.")
    project_id = _task_id(project.get("id"))
    objective = str(project.get("title") or "").strip()
    if not project_id or not objective:
        raise PlanError("Project needs an id and title.")

    columns = project.get("columns") if isinstance(project.get("columns"), list) else []
    column_titles = {
        _task_id(column.get("id")): str(column.get("title") or "").strip().lower()
        for column in columns if isinstance(column, dict) and _task_id(column.get("id"))
    }
    states = {
        "backlog": "queued", "to do": "queued", "todo": "queued",
        "in progress": "in_progress", "doing": "in_progress",
        "review": "review", "blocked": "blocked",
        "done": "completed", "complete": "completed",
        "completed": "completed", "published": "completed",
    }
    tasks = []
    raw_tasks = project.get("tasks")
    if not isinstance(raw_tasks, list):
        raise PlanError("Project tasks must be a list.")
    for raw in raw_tasks:
        if not isinstance(raw, dict):
            raise PlanError("Every project task must be an object.")
        column_state = states.get(column_titles.get(_task_id(raw.get("columnId")), ""), "queued")
        status = str(raw.get("status") or column_state).strip().lower()
        if raw.get("completedAt"):
            status = "completed"
        task = {
            "id": _task_id(raw.get("id")),
            "title": str(raw.get("title") or "").strip(),
            "assignee": raw.get("assignee"),
            "depends_on": raw.get("depends_on", raw.get("dependsOn", [])),
            "status": status,
        }
        action_type = raw.get("action_type", raw.get("actionType"))
        if action_type:
            task["action_type"] = action_type
        tasks.append(task)

    plan = validate_plan({
        "objective": objective,
        "tasks": tasks,
    })
    plan["project_id"] = project_id
    return plan

def project_plan_snapshot(project):
    """Build a read-only API snapshot of a project's Director plan."""
    plan = project_to_plan(project)
    ready = ready_tasks(plan["tasks"])
    return {
        "project_id": plan["project_id"],
        "objective": plan["objective"],
        "tasks": plan["tasks"],
        "ready_task_ids": [task["id"] for task in ready],
    }

def workflow_ready_task_ids(project, stored_plan):
    """Return task IDs safe for the legacy workflow to dispatch.

    Live board columns provide current progress; persisted Director approval
    decisions are overlaid so sensitive tasks cannot enter the backlog runner
    before explicit approval. This function is read-only.
    """
    live = project_to_plan(project)
    if not isinstance(stored_plan, dict) or not isinstance(stored_plan.get("tasks"), list):
        raise PlanError("Stored Director plan is invalid.")
    saved_by_id = {
        _task_id(task.get("id")): task
        for task in stored_plan["tasks"]
        if isinstance(task, dict) and _task_id(task.get("id"))
    }
    for task in live["tasks"]:
        saved = saved_by_id.get(task["id"])
        if not saved:
            continue
        if saved.get("approval_required") or saved.get("action_type"):
            task["approval_required"] = True
            task["action_type"] = saved.get("action_type") or task.get("action_type")
            task["approval_status"] = saved.get("approval_status")
            task["approval_note"] = saved.get("approval_note", "")
            if saved.get("approval_status") == "rejected":
                task["status"] = "cancelled"
            elif task["status"] == "awaiting_approval" and saved.get("approval_status") == "approved":
                task["status"] = saved.get("status", "queued")
    return [task["id"] for task in ready_tasks(live["tasks"])]
