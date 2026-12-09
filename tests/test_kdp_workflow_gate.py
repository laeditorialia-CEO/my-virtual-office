import os
import pathlib
import tempfile
import unittest
from unittest.mock import patch

ROOT = pathlib.Path(__file__).resolve().parents[1]
import sys
sys.path.insert(0, str(ROOT / "app"))

from kdp_approvals import ApprovalLedger
from kdp_workflow_gate import check_task_gate


class KdpWorkflowGateTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.env = patch.dict(os.environ, {"VO_STATUS_DIR": self.temp.name})
        self.env.start()
        self.addCleanup(self.env.stop)
        self.addCleanup(self.temp.cleanup)
        self.project = {"tags": ["kdp", "la-pandilla-de-medianoche"]}

    def test_internal_kdp_task_needs_no_approval(self):
        allowed, reason = check_task_gate(self.project, {"id": "task-1"})
        self.assertTrue(allowed)
        self.assertEqual(reason, "")

    def test_reserved_action_without_approval_is_blocked(self):
        allowed, reason = check_task_gate(self.project, {
            "id": "task-2", "kdp_reserved_action": "publish",
            "kdp_approval_scope": "instagram:episode-2",
        })
        self.assertFalse(allowed)
        self.assertIn("approval ID", reason)

    def test_exact_approval_allows_reserved_action(self):
        ledger = ApprovalLedger()
        row = ledger.request(task_id="task-3", action="publish",
                             scope="instagram:episode-3", requested_by="office-owner")
        ledger.decide(row["approval_id"], status="approved",
                      decided_by="office-owner", note="Approved")
        allowed, reason = check_task_gate(self.project, {
            "id": "task-3", "kdp_reserved_action": "publish",
            "kdp_approval_id": row["approval_id"],
            "kdp_approval_scope": "instagram:episode-3",
        })
        self.assertTrue(allowed)
        self.assertEqual(reason, "")

    def test_scope_mismatch_and_unapproved_status_are_blocked(self):
        ledger = ApprovalLedger()
        row = ledger.request(task_id="task-4", action="schedule",
                             scope="instagram:episode-4", requested_by="office-owner")
        ledger.decide(row["approval_id"], status="approved", decided_by="office-owner")
        allowed, reason = check_task_gate(self.project, {
            "id": "task-4", "kdp_reserved_action": "schedule",
            "kdp_approval_id": row["approval_id"],
            "kdp_approval_scope": "instagram:episode-5",
        })
        self.assertFalse(allowed)
        self.assertIn("exact requested scope", reason)

    def test_unknown_action_fails_closed(self):
        allowed, reason = check_task_gate(self.project, {
            "id": "task-5", "kdp_reserved_action": "publish_everything",
        })
        self.assertFalse(allowed)
        self.assertIn("Unknown", reason)

    def test_non_kdp_project_is_not_affected(self):
        allowed, reason = check_task_gate({"tags": ["general"]}, {
            "id": "task-6", "kdp_reserved_action": "publish",
        })
        self.assertTrue(allowed)
        self.assertEqual(reason, "")


if __name__ == "__main__":
    unittest.main()
