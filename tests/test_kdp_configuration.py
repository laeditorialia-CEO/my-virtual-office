"""Contract tests for the KDP configuration layer (no live office or credentials needed)."""
import json
import pathlib
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[1]
CONFIG = ROOT / "config" / "kdp"


def load(relative):
    with (CONFIG / relative).open(encoding="utf-8") as handle:
        return json.load(handle)


class KDPConfigurationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.lines = load("production-lines.json")
        cls.roles = load("roles.json")
        cls.workflow = load("workflows/short-form-production.json")
        cls.policy = load("approval-policy.json")
        cls.runtime = load("runtime-integration.json")

    def test_first_line_is_canonical_and_immutable(self):
        first = self.lines["production_lines"][0]
        self.assertEqual(first["id"], "la-pandilla-de-medianoche")
        preservation = first["preservation"]
        self.assertTrue(preservation["canonical_source"])
        self.assertFalse(preservation["overwrite_allowed"])
        self.assertFalse(preservation["regeneration_allowed"])
        self.assertFalse(preservation["migration_allowed"])

    def test_workflow_owners_exist(self):
        role_ids = {role["id"] for role in self.roles["roles"]}
        for transition in self.workflow["transitions"]:
            self.assertIn(transition["owner"], role_ids)

    def test_human_gates_are_never_autonomous(self):
        policy_gates = set(self.policy["human_approval_required_before"])
        safety = self.runtime["safety_gates"]
        self.assertFalse(safety["external_contact"])
        self.assertFalse(safety["paid_actions"])
        self.assertFalse(safety["public_scheduling"])
        self.assertFalse(safety["public_publication"])
        self.assertFalse(safety["canonical_asset_write_access"])
        self.assertEqual(
            set(safety["approval_required_for"]),
            {"spend", "publish", "schedule", "external_contact",
             "canonical_asset_change", "credentials_or_permissions_change",
             "infrastructure_or_dns_change"},
        )
        self.assertTrue(policy_gates)

    def test_every_workflow_state_maps_to_native_board(self):
        states = set(self.workflow["states"])
        mapping = self.runtime["state_to_native_column"]
        self.assertEqual(set(mapping), states)
        native = set(self.runtime["project_bootstrap"]["default_columns"])
        self.assertTrue(set(mapping.values()).issubset(native))

    def test_runtime_reuses_existing_office_apis(self):
        runtime = self.runtime["native_runtime"]
        self.assertEqual(runtime["project_api"], "/api/projects")
        self.assertEqual(runtime["task_api"], "/api/projects/{project_id}/tasks")
        self.assertIn("MarkdownProjectStore", runtime["persistence"])
        self.assertEqual(self.runtime["agent_binding"]["status"], "pending_live_roster_mapping")

    def test_no_live_side_effects_in_bootstrap_contract(self):
        bootstrap = self.runtime["project_bootstrap"]
        self.assertTrue(bootstrap["create_only_if_missing"])
        self.assertTrue(bootstrap["do_not_delete_or_recreate_existing_project"])


if __name__ == "__main__":
    unittest.main()
