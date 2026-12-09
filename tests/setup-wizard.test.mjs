import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const page = await readFile(new URL("../index.html", import.meta.url), "utf8");
const adapter = await readFile(new URL("../backend-adapter.js", import.meta.url), "utf8");
const setupSql = await readFile(new URL("../supabase/setup.sql", import.meta.url), "utf8");

test("la oficina ofrece un asistente visible de conexión Supabase", () => {
  for (const id of ["setup", "supabaseUrl", "supabaseKey", "connectBackend", "createAccount", "signIn", "signOut", "setupMessage"]) {
    assert.ok(page.includes('id="' + id + '"'), id);
  }
  assert.match(page, /data-tab="setup"/);
});

test("solo persiste URL y clave pública; no persiste contraseñas", () => {
  assert.match(page, /mvo_supabase_public_config/);
  assert.match(page, /anonKey:\$\("supabaseKey"\)\.value\.trim\(\)/);
  assert.doesNotMatch(page, /localStorage\.setItem\([^\n]*authPassword/);
  assert.match(page, /Nunca uses service_role ni una clave secreta/);
});

test("el asistente comprueba conexión y permite alta e inicio de sesión", () => {
  assert.match(adapter, /async function checkConnection\(\)/);
  assert.match(adapter, /async function signUp\(email, password\)/);
  assert.match(adapter, /signInWithPassword/);
  assert.match(page, /MVOBackend\.checkConnection\(\)/);
  assert.match(page, /MVOBackend\.signUp\(/);
  assert.match(page, /MVOBackend\.signIn\(/);
});

test("el script de instalación contiene las tres migraciones en orden", () => {
  const schema = setupSql.indexOf("create table if not exists public.profiles");
  const trigger = setupSql.indexOf("create or replace function public.handle_new_user_profile");
  const queue = setupSql.indexOf("public.agent_jobs");
  assert.ok(schema >= 0 && trigger > schema && queue > trigger);
});
