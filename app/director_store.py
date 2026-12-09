"""SQLite persistence for Director plans, approvals and audit events.

The store is intentionally independent from the existing project-board store.
It never starts provider work or modifies project-board records.
"""
from __future__ import annotations

import json
import os
import sqlite3
from contextlib import closing
from datetime import datetime, timezone
from pathlib import Path

from director_orchestrator import PlanError, resolve_approval, validate_plan


def _now():
    return datetime.now(timezone.utc).isoformat()


class DirectorStore:
    """Small transactional store; callers must enforce owner authorization."""

    def __init__(self, database_path):
        self.path = Path(database_path)
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self._initialize()

    def _connect(self):
        conn = sqlite3.connect(str(self.path), timeout=10, isolation_level=None)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA foreign_keys = ON")
        conn.execute("PRAGMA busy_timeout = 10000")
        return conn

    def _initialize(self):
        with closing(self._connect()) as conn:
            conn.execute("PRAGMA journal_mode = WAL")
            conn.executescript("""
                CREATE TABLE IF NOT EXISTS director_plans (
                    project_id TEXT PRIMARY KEY,
                    objective TEXT NOT NULL,
                    plan_json TEXT NOT NULL,
                    revision INTEGER NOT NULL DEFAULT 1,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS director_approvals (
                    project_id TEXT NOT NULL,
                    task_id TEXT NOT NULL,
                    decision TEXT NOT NULL CHECK(decision IN ('approved', 'rejected')),
                    note TEXT NOT NULL DEFAULT '',
                    actor TEXT NOT NULL,
                    decided_at TEXT NOT NULL,
                    PRIMARY KEY(project_id, task_id),
                    FOREIGN KEY(project_id) REFERENCES director_plans(project_id) ON DELETE CASCADE
                );
                CREATE TABLE IF NOT EXISTS director_events (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    project_id TEXT NOT NULL,
                    task_id TEXT,
                    event_type TEXT NOT NULL,
                    actor TEXT NOT NULL,
                    detail_json TEXT NOT NULL DEFAULT '{}',
                    created_at TEXT NOT NULL,
                    FOREIGN KEY(project_id) REFERENCES director_plans(project_id) ON DELETE CASCADE
                );
                CREATE INDEX IF NOT EXISTS idx_director_events_project
                    ON director_events(project_id, id);
            """)
        try:
            os.chmod(self.path, 0o600)
        except OSError:
            pass

    @staticmethod
    def _dump(value):
        return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"))

    def save_plan(self, project_id, plan):
        project_id = str(project_id or "").strip()
        if not project_id:
            raise PlanError("Project id is required.")
        normalized = validate_plan(plan)
        now = _now()
        with closing(self._connect()) as conn:
            conn.execute("BEGIN IMMEDIATE")
            row = conn.execute(
                "SELECT plan_json, revision, created_at FROM director_plans WHERE project_id = ?",
                (project_id,),
            ).fetchone()
            created_at = row["created_at"] if row else now
            revision = int(row["revision"]) + 1 if row else 1
            if row:
                previous = json.loads(row["plan_json"])
                previous_tasks = {t["id"]: t for t in previous.get("tasks", [])}
                for task in normalized["tasks"]:
                    old = previous_tasks.get(task["id"])
                    if old and old.get("approval_status") in {"approved", "rejected"}:
                        task["approval_status"] = old["approval_status"]
                        task["approval_note"] = old.get("approval_note", "")
                        task["status"] = old.get("status", task["status"])
            conn.execute("""
                INSERT INTO director_plans(project_id, objective, plan_json, revision, created_at, updated_at)
                VALUES(?, ?, ?, ?, ?, ?)
                ON CONFLICT(project_id) DO UPDATE SET
                    objective=excluded.objective, plan_json=excluded.plan_json,
                    revision=excluded.revision, updated_at=excluded.updated_at
            """, (project_id, normalized["objective"], self._dump(normalized),
                  revision, created_at, now))
            conn.execute(
                "INSERT INTO director_events(project_id, event_type, actor, detail_json, created_at) VALUES(?, ?, ?, ?, ?)",
                (project_id, "plan_saved", "system", self._dump({"revision": revision}), now),
            )
            conn.execute("COMMIT")
        return {"project_id": project_id, "revision": revision, "updated_at": now}

    def get_plan(self, project_id):
        with closing(self._connect()) as conn:
            row = conn.execute(
                "SELECT project_id, objective, plan_json, revision, created_at, updated_at "
                "FROM director_plans WHERE project_id = ?",
                (str(project_id or "").strip(),),
            ).fetchone()
        if not row:
            return None
        return {
            "project_id": row["project_id"],
            "objective": row["objective"],
            "plan": json.loads(row["plan_json"]),
            "revision": row["revision"],
            "created_at": row["created_at"],
            "updated_at": row["updated_at"],
        }

    def decide_approval(self, project_id, task_id, decision, actor, note=""):
        project_id = str(project_id or "").strip()
        task_id = str(task_id or "").strip()
        actor = str(actor or "").strip()
        if not project_id or not task_id or not actor:
            raise PlanError("Project, task and approving owner are required.")
        now = _now()
        with closing(self._connect()) as conn:
            conn.execute("BEGIN IMMEDIATE")
            row = conn.execute(
                "SELECT plan_json, revision FROM director_plans WHERE project_id = ?",
                (project_id,),
            ).fetchone()
            if not row:
                raise PlanError("Director plan was not found.")
            plan = json.loads(row["plan_json"])
            task = next((t for t in plan["tasks"] if t["id"] == task_id), None)
            if task is None:
                raise PlanError("Task was not found in the Director plan.")
            updated = resolve_approval(task, decision, note)
            plan["tasks"] = [updated if t["id"] == task_id else t for t in plan["tasks"]]
            revision = int(row["revision"]) + 1
            conn.execute(
                "UPDATE director_plans SET plan_json=?, revision=?, updated_at=? WHERE project_id=?",
                (self._dump(plan), revision, now, project_id),
            )
            conn.execute(
                "INSERT INTO director_approvals(project_id, task_id, decision, note, actor, decided_at) "
                "VALUES(?, ?, ?, ?, ?, ?)",
                (project_id, task_id, updated["approval_status"],
                 updated.get("approval_note", ""), actor, now),
            )
            conn.execute(
                "INSERT INTO director_events(project_id, task_id, event_type, actor, detail_json, created_at) "
                "VALUES(?, ?, ?, ?, ?, ?)",
                (project_id, task_id, "approval_" + updated["approval_status"], actor,
                 self._dump({"note": updated.get("approval_note", ""), "revision": revision}), now),
            )
            conn.execute("COMMIT")
        return {"project_id": project_id, "revision": revision, "task": updated}

    def list_events(self, project_id, limit=100):
        limit = max(1, min(500, int(limit)))
        with closing(self._connect()) as conn:
            rows = conn.execute(
                "SELECT id, task_id, event_type, actor, detail_json, created_at "
                "FROM director_events WHERE project_id=? ORDER BY id DESC LIMIT ?",
                (str(project_id or "").strip(), limit),
            ).fetchall()
        return [{
            "id": row["id"], "task_id": row["task_id"],
            "event_type": row["event_type"], "actor": row["actor"],
            "detail": json.loads(row["detail_json"]), "created_at": row["created_at"],
        } for row in rows]
