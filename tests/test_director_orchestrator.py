"""Tests for Director orchestration governance primitives."""
import sys
import unittest
from pathlib import Path

APP = Path(__file__).resolve().parents[1] / "app"
sys.path.insert(0, str(APP))

from director_orchestrator import (  # noqa: E402
    PlanError, cancel_tree, project_plan_snapshot, ready_tasks, resolve_approval, validate_plan,
)


class PlanValidationTests(unittest.TestCase):
    def test_valid_plan_and_sensitive_gate(self):
        plan = validate_plan({
            "objective": "Prepare a campaign",
            "tasks": [
                {"id": "research", "title": "Research audience"},
                {"id": "publish", "title": "Publish campaign", "depends_on": ["research"],
                 "action_type": "publish"},
            ],
        })
        self.assertEqual(plan["tasks"][1]["status"], "awaiting_approval")
        self.assertTrue(plan["tasks"][1]["approval_required"])

    def test_rejects_unknown_dependency(self):
        with self.assertRaises(PlanError):
            validate_plan({"objective": "x", "tasks": [
                {"id": "a", "title": "A", "depends_on": ["missing"]},
            ]})

    def test_rejects_dependency_cycle(self):
        with self.assertRaises(PlanError):
            validate_plan({"objective": "x", "tasks": [
                {"id": "a", "title": "A", "depends_on": ["b"]},
                {"id": "b", "title": "B", "depends_on": ["a"]},
            ]})


class SchedulingTests(unittest.TestCase):
    def test_only_completed_dependencies_release_work(self):
        tasks = [
            {"id": "a", "status": "completed"},
            {"id": "b", "status": "queued", "depends_on": ["a"]},
            {"id": "c", "status": "queued", "depends_on": ["missing"]},
            {"id": "d", "status": "awaiting_approval", "approval_required": True},
        ]
        self.assertEqual([t["id"] for t in ready_tasks(tasks)], ["b"])

    def test_approval_is_bound_to_one_task(self):
        task = {"id": "p", "status": "awaiting_approval", "approval_required": True,
                "action_type": "publish"}
        approved = resolve_approval(task, "approved", "Approved for this post only")
        self.assertEqual(approved["status"], "queued")
        self.assertEqual([t["id"] for t in ready_tasks([approved])], ["p"])
        self.assertEqual(task["status"], "awaiting_approval")
        rejected = resolve_approval(task, "rejected")
        self.assertEqual(rejected["status"], "cancelled")


class ApprovalSafetyTests(unittest.TestCase):
    def test_cancelled_sensitive_task_cannot_be_reapproved(self):
        task = {
            "id": "publish",
            "status": "cancelled",
            "approval_required": True,
            "action_type": "publish",
        }
        with self.assertRaises(PlanError):
            resolve_approval(task, "approved")
        self.assertEqual(task["status"], "cancelled")

    def test_approval_is_one_shot(self):
        task = {
            "id": "spend",
            "status": "awaiting_approval",
            "approval_required": True,
            "action_type": "spend",
        }
        approved = resolve_approval(task, "approved", "Approved once")
        with self.assertRaises(PlanError):
            resolve_approval(approved, "rejected")
        self.assertEqual(approved["status"], "queued")
        self.assertEqual(approved["approval_status"], "approved")

    def test_completed_sensitive_task_cannot_be_reopened(self):
        task = {
            "id": "commitment",
            "status": "completed",
            "approval_required": True,
            "action_type": "external_commitment",
        }
        with self.assertRaises(PlanError):
            resolve_approval(task, "approved")


class CancellationTests(unittest.TestCase):
    def test_cancellation_propagates_to_descendants_and_dependents(self):
        tasks = [
            {"id": "root", "status": "queued"},
            {"id": "child", "status": "queued", "parent_task_id": "root"},
            {"id": "dependent", "status": "in_progress", "depends_on": ["child"]},
            {"id": "done", "status": "completed", "depends_on": ["root"]},
        ]
        result = {t["id"]: t for t in cancel_tree(tasks, "root")}
        self.assertEqual(result["root"]["status"], "cancelled")
        self.assertEqual(result["child"]["status"], "cancelled")
        self.assertTrue(result["dependent"]["cancellation_requested"])
        self.assertEqual(result["done"]["status"], "completed")
        self.assertEqual(tasks[0]["status"], "queued")


# The adapter tests intentionally exercise the existing board schema without writes.
class ExistingProjectAdapterTests(unittest.TestCase):
    def test_maps_existing_board_columns_without_mutating_project(self):
        from director_orchestrator import project_to_plan

        project = {
            "id": "p1",
            "title": "Editorial launch",
            "columns": [
                {"id": "backlog", "title": "Backlog"},
                {"id": "doing", "title": "In Progress"},
                {"id": "review", "title": "Review"},
                {"id": "done", "title": "Done"},
            ],
            "tasks": [
                {"id": "research", "title": "Research", "columnId": "done"},
                {"id": "draft", "title": "Draft", "columnId": "doing",
                 "dependsOn": ["research"], "assignee": "writer"},
                {"id": "publish", "title": "Publish", "columnId": "backlog",
                 "actionType": "publish"},
            ],
        }
        original = __import__("copy").deepcopy(project)
        plan = project_to_plan(project)
        self.assertEqual(plan["project_id"], "p1")
        self.assertEqual([task["status"] for task in plan["tasks"]],
                         ["completed", "in_progress", "awaiting_approval"])
        self.assertEqual(plan["tasks"][1]["depends_on"], ["research"])
        self.assertEqual(project, original)


    def test_project_plan_snapshot_lists_only_dependency_ready_work(self):
        project = {
            "id": "p2",
            "title": "Launch",
            "columns": [
                {"id": "backlog", "title": "Backlog"},
                {"id": "done", "title": "Done"},
            ],
            "tasks": [
                {"id": "source", "title": "Source material", "columnId": "done"},
                {"id": "draft", "title": "Draft copy", "columnId": "backlog",
                 "dependsOn": ["source"]},
                {"id": "publish", "title": "Publish", "columnId": "backlog",
                 "actionType": "publish"},
                {"id": "blocked", "title": "Blocked draft", "columnId": "backlog",
                 "dependsOn": ["publish"]},
            ],
        }
        original = __import__("copy").deepcopy(project)
        snapshot = project_plan_snapshot(project)
        self.assertEqual(snapshot["project_id"], "p2")
        self.assertEqual(snapshot["ready_task_ids"], ["draft"])
        self.assertEqual(project, original)


    def test_workflow_gate_requires_sensitive_approval_and_completed_dependencies(self):
        from director_orchestrator import workflow_ready_task_ids

        project = {
            "id": "p3", "title": "Launch",
            "columns": [
                {"id": "backlog", "title": "Backlog"},
                {"id": "done", "title": "Done"},
            ],
            "tasks": [
                {"id": "research", "title": "Research", "columnId": "done"},
                {"id": "draft", "title": "Draft", "columnId": "backlog",
                 "dependsOn": ["research"]},
                {"id": "publish", "title": "Publish", "columnId": "backlog",
                 "actionType": "publish"},
                {"id": "announce", "title": "Announce", "columnId": "backlog",
                 "dependsOn": ["publish"]},
            ],
        }
        pending = {"tasks": [
            {"id": "publish", "title": "Publish", "action_type": "publish",
             "approval_required": True, "status": "awaiting_approval"}
        ]}
        approved = {"tasks": [
            {"id": "publish", "title": "Publish", "action_type": "publish",
             "approval_required": True, "approval_status": "approved", "status": "queued"}
        ]}
        rejected = {"tasks": [
            {"id": "publish", "title": "Publish", "action_type": "publish",
             "approval_required": True, "approval_status": "rejected", "status": "cancelled"}
        ]}
        original = __import__("copy").deepcopy(project)
        self.assertEqual(workflow_ready_task_ids(project, pending), ["draft"])
        self.assertEqual(workflow_ready_task_ids(project, approved), ["draft", "publish"])
        self.assertEqual(workflow_ready_task_ids(project, rejected), ["draft"])
        self.assertEqual(project, original)

    def test_rejects_malformed_existing_project_task(self):
        from director_orchestrator import project_to_plan
        with self.assertRaises(PlanError):
            project_to_plan({
                "id": "p1", "title": "Project",
                "columns": [], "tasks": [{"id": "", "title": "Missing id"}],
            })


if __name__ == "__main__":
    unittest.main()
