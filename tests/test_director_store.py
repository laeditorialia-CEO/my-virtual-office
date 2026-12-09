"""Persistence tests for DirectorStore."""
import sys
import tempfile
import unittest
from pathlib import Path

APP = Path(__file__).resolve().parents[1] / "app"
sys.path.insert(0, str(APP))

from director_orchestrator import PlanError
from director_store import DirectorStore


class DirectorStoreTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.store = DirectorStore(Path(self.temp.name) / "director.sqlite3")
        self.plan = {
            "objective": "Launch editorial project",
            "tasks": [
                {"id": "draft", "title": "Draft copy"},
                {"id": "publish", "title": "Publish", "action_type": "publish"},
            ],
        }

    def tearDown(self):
        self.temp.cleanup()

    def test_plan_persists_across_store_instances(self):
        saved = self.store.save_plan("project-1", self.plan)
        other = DirectorStore(Path(self.temp.name) / "director.sqlite3")
        loaded = other.get_plan("project-1")
        self.assertEqual(saved["revision"], 1)
        self.assertEqual(loaded["plan"]["objective"], self.plan["objective"])
        self.assertEqual(loaded["revision"], 1)

    def test_approval_is_transactional_and_one_shot(self):
        self.store.save_plan("project-1", self.plan)
        result = self.store.decide_approval("project-1", "publish", "approved", "owner", "Ready")
        self.assertEqual(result["task"]["status"], "queued")
        self.assertEqual(result["task"]["approval_status"], "approved")
        with self.assertRaises(PlanError):
            self.store.decide_approval("project-1", "publish", "rejected", "owner")
        events = self.store.list_events("project-1")
        self.assertEqual(events[0]["event_type"], "approval_approved")
        self.assertEqual(events[0]["actor"], "owner")

    def test_rejected_approval_cannot_be_reopened_by_plan_refresh(self):
        self.store.save_plan("project-1", self.plan)
        self.store.decide_approval("project-1", "publish", "rejected", "owner")
        self.store.save_plan("project-1", self.plan)
        task = next(t for t in self.store.get_plan("project-1")["plan"]["tasks"]
                    if t["id"] == "publish")
        self.assertEqual(task["approval_status"], "rejected")
        self.assertEqual(task["status"], "cancelled")

    def test_invalid_or_empty_plan_is_not_persisted(self):
        with self.assertRaises(PlanError):
            self.store.save_plan("project-1", {"objective": "Empty", "tasks": []})
        self.assertIsNone(self.store.get_plan("project-1"))

    def test_approval_requires_owner_identity_and_existing_task(self):
        self.store.save_plan("project-1", self.plan)
        with self.assertRaises(PlanError):
            self.store.decide_approval("project-1", "publish", "approved", "")
        with self.assertRaises(PlanError):
            self.store.decide_approval("project-1", "missing", "approved", "owner")


if __name__ == "__main__":
    unittest.main()
