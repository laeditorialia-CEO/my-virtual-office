#!/usr/bin/env node
import { mkdir, writeFile } from "node:fs/promises";

const allowedDepartments = new Set(["platform", "social", "kdp", "youtube", "trading", "shared"]);
const allowedRisks = new Set(["low", "medium", "high", "critical"]);
const fail = (message) => { console.error(`TASK_REJECTED: ${message}`); process.exit(1); };
const taskId = process.env.TASK_ID ?? "";
const department = process.env.DEPARTMENT ?? "";
const request = (process.env.REQUEST ?? "").trim();
const risk = process.env.RISK ?? "";

if (!/^[a-z0-9][a-z0-9-]{2,63}$/.test(taskId)) fail("invalid task id");
if (!allowedDepartments.has(department)) fail("unsupported department");
if (request.length < 12 || request.length > 4000) fail("request must contain 12–4000 characters");
if (!allowedRisks.has(risk)) fail("invalid risk classification");

// The intake stage never executes model output or user-provided shell/code.
const highRisk = risk === "high" || risk === "critical";
const record = {
  task_id: taskId,
  department,
  request,
  risk,
  approval_required: true,
  execution_mode: "plan-only",
  permissions: { repository_write: false, production_access: false, secrets_access: false, external_actions: false },
  gate: highRisk ? "human_review_required" : "awaiting_planner",
  created_at: new Date().toISOString()
};
await mkdir("engineering-artifacts", { recursive: true });
await writeFile("engineering-artifacts/task.json", JSON.stringify(record, null, 2) + "\n", { flag: "wx" });
console.log(JSON.stringify({ accepted: true, task_id: taskId, department, risk, gate: record.gate, execution_mode: record.execution_mode }));
