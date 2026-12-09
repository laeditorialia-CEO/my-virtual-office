import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const schema = await readFile(new URL("../supabase/migrations/202612090001_initial_office_schema.sql", import.meta.url), "utf8");
const profileTrigger = await readFile(new URL("../supabase/migrations/202612090002_auth_profile_trigger.sql", import.meta.url), "utf8");

test("todas las tablas activan RLS", () => {
  for (const table of ["profiles", "departments", "projects", "agents", "tasks", "deliverables", "approvals", "activity_logs"]) {
    assert.ok(schema.includes("alter table public." + table + " enable row level security"), table);
  }
});

test("el cliente no recibe permisos para decidir o borrar aprobaciones", () => {
  assert.ok(schema.includes("grant select, insert on public.approvals to authenticated"));
  assert.ok(!/grant[^;]*update[^;]*public\.approvals/i.test(schema));
  assert.ok(!/grant[^;]*delete[^;]*public\.approvals/i.test(schema));
  assert.ok(schema.includes("Approval decisions must be processed by the trusted server"));
});

test("los usuarios Auth reciben perfil automáticamente", () => {
  assert.match(profileTrigger, /security definer/i);
  assert.match(profileTrigger, /set search_path = public/i);
  assert.match(profileTrigger, /after insert on auth\.users/i);
  assert.match(profileTrigger, /on conflict \(id\) do nothing/i);
});
