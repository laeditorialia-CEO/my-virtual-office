"""Tests for the persistent KDP approval ledger."""
import json
import pathlib
import tempfile
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[1]
import sys
sys.path.insert(0, str(ROOT / "app"))
from kdp_approvals import ApprovalLedger, ApprovalLedgerError


class ApprovalLedgerTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.path = pathlib.Path(self.temp.name) / "approvals.json"
        self.ledger = ApprovalLedger(self.path)

    def tearDown(self):
        self.temp.cleanup()

    def test_request_is_pending_persistent_and_deduplicated(self):
        first = self.ledger.request(task_id="task-1", action="publish",
                                    scope="instagram:reel-01", requested_by="editor-agent")
        second = self.ledger.request(task_id="task-1", action="publish",
                                     scope="instagram:reel-01", requested_by="editor-agent")
        self.assertEqual(first["approval_id"], second["approval_id"])
        self.assertEqual(first["status"], "pending")
        self.assertEqual(len(ApprovalLedger(self.path).list()), 1)
        self.assertFalse(self.ledger.is_approved(first["approval_id"], task_id="task-1",
                                                action="publish", scope="instagram:reel-01"))

    def test_exact_approval_allows_only_matching_scope(self):
        row = self.ledger.request(task_id="task-2", action="spend",
                                  scope="EUR 25: stock footage licence", requested_by="producer")
        decided = self.ledger.decide(row["approval_id"], status="approved",
                                     decided_by="owner", note="Approved up to EUR 25.")
        self.assertEqual(decided["status"], "approved")
        self.assertTrue(self.ledger.is_approved(row["approval_id"], task_id="task-2",
                                               action="spend", scope="EUR 25: stock footage licence"))
        self.assertFalse(self.ledger.is_approved(row["approval_id"], task_id="task-2",
                                                action="spend", scope="EUR 250: stock footage licence"))
        self.assertFalse(self.ledger.is_approved(row["approval_id"], task_id="other",
                                                action="spend", scope="EUR 25: stock footage licence"))

    def test_rejected_and_cancelled_requests_never_authorize(self):
        for status in ("rejected", "cancelled"):
            row = self.ledger.request(task_id=f"task-{status}", action="external_contact",
                                      scope="contact supplier X", requested_by="director")
            self.ledger.decide(row["approval_id"], status=status, decided_by="owner")
            self.assertFalse(self.ledger.is_approved(row["approval_id"], task_id=row["task_id"],
                                                    action="external_contact", scope="contact supplier X"))

    def test_invalid_actions_and_second_decision_are_rejected(self):
        with self.assertRaises(ApprovalLedgerError):
            self.ledger.request(task_id="t", action="publish-anything", scope="all", requested_by="agent")
        row = self.ledger.request(task_id="t", action="publish", scope="post-1", requested_by="agent")
        self.ledger.decide(row["approval_id"], status="rejected", decided_by="owner")
        with self.assertRaises(ApprovalLedgerError):
            self.ledger.decide(row["approval_id"], status="approved", decided_by="owner")

    def test_corrupt_ledger_fails_closed_without_overwriting(self):
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self.path.write_text("{broken", encoding="utf-8")
        with self.assertRaises(ApprovalLedgerError):
            self.ledger.request(task_id="t", action="publish", scope="post", requested_by="agent")
        self.assertEqual(self.path.read_text(encoding="utf-8"), "{broken")
        self.assertFalse(self.ledger.is_approved("missing", task_id="t", action="publish", scope="post"))

    def test_audit_history_records_request_and_decision(self):
        row = self.ledger.request(task_id="t", action="schedule", scope="post-2", requested_by="agent")
        self.ledger.decide(row["approval_id"], status="approved", decided_by="owner")
        data = json.loads(self.path.read_text(encoding="utf-8"))
        self.assertEqual([event["event"] for event in data["audit"]],
                         ["approval.requested", "approval.approved"])


if __name__ == "__main__":
    unittest.main()
