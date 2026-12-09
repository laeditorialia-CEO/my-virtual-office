"""Contract tests for the KDP configuration and safe office bootstrap."""
import json
import pathlib
import sys
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[1]
CONFIG = ROOT / "config" / "kdp"


def load(relative):
    with (CONFIG / relative).open(encoding="utf-8") as handle:
        return json.load(handle)


sys.path.insert(0, str(ROOT / "scripts"))
from bootstrap_kdp_office import load_config, plan_bootstrap


class KDPConfigurationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.lines = load("production-lines.json")
        cls.roles = load("roles.json")
        cls.workflow = load("workflows/short-form-production.json")
        cls.policy = load("approval-policy.json")
        cls.runtime = load("runtime-integration.json")
        cls.backlog = load("bootstrap-backlog.json")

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
            if "owner" in transition:
                self.assertIn(transition["owner"], role_ids)
            else:
                self.assertEqual(transition.get("approval"), "human_required")

    def test_human_gates_are_never_autonomous(self):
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
        self.assertTrue(self.policy["human_approval_required_before"])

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

    def test_bootstrap_has_a_single_protected_production_line(self):
        self.assertEqual(self.backlog["production_line"], "la-pandilla-de-medianoche")
        self.assertEqual(load_config()["production_line"], "la-pandilla-de-medianoche")
        self.assertTrue(all(task["id"] for task in self.backlog["tasks"]))

    def test_bootstrap_plan_is_create_only_and_idempotent(self):
        config = load_config()
        first = plan_bootstrap([], config)
        self.assertEqual(first["project"], "create")
        project = {"id": "p-1", "title": config["project"]["title"],
                   "tags": config["project"]["tags"], "tasks": []}
        second = plan_bootstrap([project], config)
        self.assertEqual(second["project"], "reuse")
        self.assertEqual(second["project_id"], "p-1")
        self.assertEqual(len(second["tasks_to_create"]), len(config["tasks"]))
        project["tasks"] = [{"tags": ["kdp-seed:" + config["tasks"][0]["id"]]}]
        third = plan_bootstrap([project], config)
        self.assertEqual(len(third["tasks_to_create"]), len(config["tasks"]) - 1)
        self.assertNotIn(config["tasks"][0]["id"], third["tasks_to_create"])
        ambiguous = plan_bootstrap(
            [{"id": "p-wrong", "title": config["project"]["title"], "tags": [], "tasks": []}],
            config,
        )
        self.assertEqual(ambiguous["project"], "conflict")
        self.assertEqual(ambiguous["tasks_to_create"], [])

    def test_bootstrap_never_includes_external_or_workflow_actions(self):
        script = (ROOT / "scripts" / "bootstrap_kdp_office.py").read_text(encoding="utf-8")
        self.assertNotIn('"/workflow/start"', script)
        self.assertNotIn("canonical_asset_write", script)
        self.assertIn('"workflow_started": False', script)


if __name__ == "__main__":
    unittest.main()
