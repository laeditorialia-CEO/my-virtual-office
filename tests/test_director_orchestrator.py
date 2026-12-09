"""Tests for Director orchestration governance primitives."""
import sys
import unittest
from pathlib import Path

APP = Path(__file__).resolve().parents[1] / "app"
sys.path.insert(0, str(APP))

from director_orchestrator import (  # noqa: E402
    PlanError, cancel_tree, ready_tasks, resolve_approval, validate_plan,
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


if __name__ == "__main__":
    unittest.main()

# The adapter tests intentionally exercise the existing board schema without writes.\nclass ExistingProjectAdapterTests(unittest.TestCase):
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

    def test_rejects_malformed_existing_project_task(self):
        from director_orchestrator import project_to_plan
        with self.assertRaises(PlanError):
            project_to_plan({
                "id": "p1", "title": "Project",
                "columns": [], "tasks": [{"id": "", "title": "Missing id"}],
            })
