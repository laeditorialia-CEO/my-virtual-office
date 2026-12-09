#!/usr/bin/env python3
"""Idempotent bootstrap for the KDP project in an existing My Virtual Office.

Safe by default: only reads the office unless --apply is supplied.
Never starts workflows, publishes, schedules, contacts third parties, spends money,
or reads/writes the canonical creative asset files.
"""
from __future__ import annotations

import argparse
import json
import os
import sys
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CONFIG = ROOT / "config" / "kdp" / "bootstrap-backlog.json"
LINE_ID = "la-pandilla-de-medianoche"
SEED_PREFIX = "kdp-seed:"


def load_config(path: Path = CONFIG) -> dict:
    with path.open(encoding="utf-8") as handle:
        data = json.load(handle)
    if data.get("production_line") != LINE_ID:
        raise ValueError("Unexpected KDP production line; refusing to bootstrap.")
    return data


def plan_bootstrap(projects: list[dict], config: dict) -> dict:
    """Return a deterministic create-only plan; never proposes edits or deletions."""
    tags = set(config["project"]["tags"])
    same_title = [item for item in projects if item.get("title") == config["project"]["title"]]
    if len(same_title) > 1:
        return {"project": "conflict", "reason": "multiple projects share the canonical KDP title",
                "project_id": None, "tasks_to_create": []}
    project = same_title[0] if same_title else None
    if project is not None and not tags.issubset(set(project.get("tags") or [])):
        return {"project": "conflict", "reason": "a project has the canonical title but lacks the KDP identity tags",
                "project_id": project.get("id"), "tasks_to_create": []}
    if project is None:
        return {"project": "create", "project_id": None, "tasks_to_create": [t["id"] for t in config["tasks"]]}
    existing = project.get("tasks") or []
    existing_seed_ids = {
        tag[len(SEED_PREFIX):]
        for task in existing
        for tag in (task.get("tags") or [])
        if isinstance(tag, str) and tag.startswith(SEED_PREFIX)
    }
    missing = [task["id"] for task in config["tasks"] if task["id"] not in existing_seed_ids]
    return {"project": "reuse", "project_id": project.get("id"), "tasks_to_create": missing}


class OfficeAPI:
    def __init__(self, base_url: str, timeout: float = 10.0):
        self.base = base_url.rstrip("/") + "/"
        self.timeout = timeout

    def request(self, method: str, path: str, body: dict | None = None) -> dict:
        data = None if body is None else json.dumps(body).encode("utf-8")
        request = urllib.request.Request(
            self.base + path.lstrip("/"),
            data=data,
            headers={"Accept": "application/json", "Content-Type": "application/json"},
            method=method,
        )
        try:
            with urllib.request.urlopen(request, timeout=self.timeout) as response:
                payload = json.loads(response.read().decode("utf-8"))
        except urllib.error.HTTPError as exc:
            detail = exc.read().decode("utf-8", errors="replace")[:500]
            raise RuntimeError(f"Office API {method} {path}: HTTP {exc.code}: {detail}") from exc
        except urllib.error.URLError as exc:
            raise RuntimeError(f"Cannot reach My Virtual Office at {self.base}: {exc.reason}") from exc
        if not isinstance(payload, dict):
            raise RuntimeError(f"Unexpected response from {method} {path}")
        return payload


def execute(api: OfficeAPI, config: dict, apply: bool = False) -> dict:
    listing = api.request("GET", "/api/projects")
    projects = listing.get("projects") or []
    plan = plan_bootstrap(projects, config)
    if plan["project"] == "conflict":
        raise RuntimeError("Bootstrap stopped safely: " + plan["reason"])
    roster_result = api.request("GET", "/api/agents")
    roster = roster_result.get("agents", roster_result.get("roster", []))
    if not isinstance(roster, list):
        roster = []

    report = {
        "mode": "apply" if apply else "dry-run",
        "project_action": plan["project"],
        "project_id": plan["project_id"],
        "tasks_created": [],
        "tasks_already_present": len(config["tasks"]) - len(plan["tasks_to_create"]),
        "agent_roster_count": len(roster),
        "agent_binding": "not performed; requires explicit, verified role-to-agent mapping",
        "workflow_started": False,
        "external_actions": False,
    }
    if not apply:
        report["tasks_to_create"] = plan["tasks_to_create"]
        return report

    project_id = plan["project_id"]
    if plan["project"] == "create":
        created = api.request("POST", "/api/projects", {
            "title": config["project"]["title"],
            "description": config["project"]["description"],
            "tags": config["project"]["tags"],
            "createdBy": "kdp-bootstrap",
        })
        project = created.get("project") or {}
        project_id = project.get("id")
        if not project_id:
            raise RuntimeError("Project creation response did not contain a project ID.")
        report["project_id"] = project_id

    current = api.request("GET", f"/api/projects/{project_id}").get("project") or {}
    columns = current.get("columns") or []
    backlog = next((column for column in columns if column.get("title", "").strip().lower() == "backlog"), None)
    if not backlog:
        raise RuntimeError("The KDP project has no Backlog column; refusing to alter its board.")
    existing_seed_ids = {
        tag[len(SEED_PREFIX):]
        for task in (current.get("tasks") or [])
        for tag in (task.get("tags") or [])
        if isinstance(tag, str) and tag.startswith(SEED_PREFIX)
    }
    for item in config["tasks"]:
        if item["id"] in existing_seed_ids:
            continue
        result = api.request("POST", f"/api/projects/{project_id}/tasks", {
            "title": item["title"],
            "description": item["description"],
            "columnId": backlog["id"],
            "priority": item["priority"],
            "by": "kdp-bootstrap",
            "tags": ["kdp", f"production-line:{LINE_ID}", f"{SEED_PREFIX}{item['id']}"],
            "checklist": [{"text": text, "done": False} for text in item["checklist"]],
        })
        if not (result.get("task") or {}).get("id"):
            raise RuntimeError(f"Task creation failed for seed {item['id']}.")
        report["tasks_created"].append(item["id"])

    return report


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--url", default=os.environ.get("VO_BASE_URL", "http://127.0.0.1:8090"),
                        help="Base URL of the office (default: VO_BASE_URL or localhost:8090)")
    parser.add_argument("--apply", action="store_true", help="Create missing project/tasks; otherwise read-only.")
    args = parser.parse_args(argv)
    try:
        report = execute(OfficeAPI(args.url), load_config(), apply=args.apply)
    except Exception as exc:
        print(json.dumps({"ok": False, "error": str(exc)}, ensure_ascii=False), file=sys.stderr)
        return 1
    print(json.dumps({"ok": True, **report}, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
