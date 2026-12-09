import test from "node:test";
import assert from "node:assert/strict";

globalThis.window = globalThis;
await import("../backend-adapter.js");

test("el adaptador arranca en modo local sin conectar ni hacer peticiones", () => {
  assert.deepEqual(MVOBackend.status(), { configured: false, mode: "local" });
});

test("rechaza URLs que no sean HTTPS de Supabase (salvo localhost)", () => {
  assert.throws(() => MVOBackend.configure({
    url: "http://example.com", anonKey: "a-public-key-that-is-long-enough"
  }), /HTTPS/);
});

test("rechaza claves service_role en el navegador", () => {
  assert.throws(() => MVOBackend.configure({
    url: "https://example.supabase.co", anonKey: "service_role-secret-placeholder"
  }), /service_role/);
});

test("acepta URL de proyecto y clave pública sin iniciar sesión ni conectar", () => {
  assert.deepEqual(MVOBackend.configure({
    url: "https://example.supabase.co", anonKey: "public-anon-key-placeholder-long-enough"
  }), { configured: true, mode: "supabase" });
  assert.deepEqual(MVOBackend.status(), { configured: true, mode: "supabase" });
});

test("solo permite tablas explícitas", async () => {
  await assert.rejects(() => MVOBackend.list("users"), /Tabla no permitida/);
});
