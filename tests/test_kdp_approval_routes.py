import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
import os
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "app"))

import kdp_approval_routes


class Access:
    def __init__(self, *, authenticated=True, can_manage=True, as_agent=False, via_session=True, via_loopback=False):
        self.authenticated = authenticated
        self.can_manage = can_manage
        self.as_agent = as_agent
        self.via_session = via_session
        self.via_loopback = via_loopback


class Handler:
    def __init__(self, body=None, access=None):
        self.body = body or {}
        self.access = access or Access()
        self.response = None

    def _vo_access(self):
        return self.access

    def _read_json_body(self, max_bytes=16384):
        return self.body

    def _send_json(self, payload, status=200):
        self.response = (status, payload)


class KdpApprovalRoutesTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.env = patch.dict("os.environ", {"VO_STATUS_DIR": self.tmp.name})
        self.env.start()
        self.addCleanup(self.env.stop)
        self.addCleanup(self.tmp.cleanup)

    def test_agent_token_cannot_read_or_decide(self):
        handler = Handler(access=Access(as_agent=True, via_session=False))
        self.assertTrue(kdp_approval_routes.dispatch(handler, "GET", "/api/kdp/approvals"))
        self.assertEqual(handler.response[0], 403)

    def test_remote_caller_on_unprotected_office_cannot_approve(self):
        handler = Handler(access=Access(authenticated=True, can_manage=True,
                                        as_agent=False, via_session=False, via_loopback=False))
        self.assertTrue(kdp_approval_routes.dispatch(handler, "GET", "/api/kdp/approvals"))
        self.assertEqual(handler.response[0], 403)

    def test_unauthenticated_user_cannot_create_request(self):
        handler = Handler(body={"task_id": "t1", "action": "publish", "scope": "episode-1"},
                          access=Access(authenticated=False, can_manage=False))
        self.assertTrue(kdp_approval_routes.dispatch(handler, "POST", "/api/kdp/approvals/request"))
        self.assertEqual(handler.response[0], 403)

    def test_owner_can_request_list_and_decide(self):
        request = Handler(body={"task_id": "t1", "action": "publish", "scope": "episode-1"})
        self.assertTrue(kdp_approval_routes.dispatch(request, "POST", "/api/kdp/approvals/request"))
        self.assertEqual(request.response[0], 201)
        approval = request.response[1]["approval"]

        listing = Handler()
        self.assertTrue(kdp_approval_routes.dispatch(listing, "GET", "/api/kdp/approvals", "status=pending"))
        self.assertEqual(len(listing.response[1]["approvals"]), 1)

        decision = Handler(body={"status": "approved", "note": "Reviewed by owner"})
        self.assertTrue(kdp_approval_routes.dispatch(
            decision, "POST", f"/api/kdp/approvals/{approval['approval_id']}/decision"))
        self.assertEqual(decision.response[1]["approval"]["status"], "approved")

    def test_invalid_action_is_rejected(self):
        handler = Handler(body={"task_id": "t1", "action": "publish_everything", "scope": "all"})
        self.assertTrue(kdp_approval_routes.dispatch(handler, "POST", "/api/kdp/approvals/request"))
        self.assertEqual(handler.response[0], 400)


if __name__ == "__main__":
    unittest.main()
