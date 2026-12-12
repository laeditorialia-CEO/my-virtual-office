import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const script = new URL("../tools/engineering/intake.mjs", import.meta.url).pathname;
function run(env) {
  const dir = mkdtempSync(join(tmpdir(), "mvo-intake-"));
  try {
    const result = spawnSync(process.execPath, [script], { cwd: dir, env: { ...process.env, ...env }, encoding: "utf8" });
    const output = result.status === 0 ? JSON.parse(readFileSync(join(dir, "engineering-artifacts/task.json"), "utf8")) : null;
    return { status: result.status, stderr: result.stderr, output };
  } finally { rmSync(dir, { recursive: true, force: true }); }
}
const valid = { TASK_ID: "social-audit-001", DEPARTMENT: "social", REQUEST: "Audit social workflow and report gaps.", RISK: "low" };

test("accepts a valid task but keeps it plan-only and all write permissions disabled", () => {
  const result = run(valid);
  assert.equal(result.status, 0);
  assert.equal(result.output.execution_mode, "plan-only");
  assert.equal(result.output.permissions.repository_write, false);
  assert.equal(result.output.permissions.production_access, false);
  assert.equal(result.output.approval_required, true);
});

test("high and critical tasks require human review", () => {
  for (const risk of ["high", "critical"]) {
    const result = run({ ...valid, RISK: risk });
    assert.equal(result.status, 0);
    assert.equal(result.output.gate, "human_review_required");
  }
});

test("rejects unsupported departments and malformed task identifiers", () => {
  assert.notEqual(run({ ...valid, DEPARTMENT: "finance" }).status, 0);
  assert.notEqual(run({ ...valid, TASK_ID: "../overwrite" }).status, 0);
});

test("rejects short requests and unsupported risk values", () => {
  assert.notEqual(run({ ...valid, REQUEST: "short" }).status, 0);
  assert.notEqual(run({ ...valid, RISK: "unbounded" }).status, 0);
});
