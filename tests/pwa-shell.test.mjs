import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const sw = await readFile(new URL("../sw.js", import.meta.url), "utf8");
const page = await readFile(new URL("../index.html", import.meta.url), "utf8");

test("la página registra el service worker solo en HTTPS", () => {
  assert.match(page, /'serviceWorker' in navigator/);
  assert.match(page, /location\.protocol === 'https:'/);
  assert.match(page, /navigator\.serviceWorker\.register\('\.\/sw\.js(?:\?v=[^']+)?'/);
});

test("el service worker precachea la carcasa de editorial y trading", () => {
  assert.match(sw, /const CACHE_NAME = "mvo-shell-v\d+"/);
  assert.match(sw, /const CORE_FILES = \["\.\/", "\.\/index\.html", "\.\/trading\/", "\.\/manifest\.webmanifest", "\.\/icon\.svg"\]/);
  assert.match(sw, /cache\.addAll\(CORE_FILES\)/);
});

test("la navegación conserva la ruta de trading sin conexión", () => {
  assert.match(sw, /request\.mode === "navigate"/);
  assert.match(sw, /const offlineFallback = tradingRoute \? "\.\/trading\/" : "\.\/index\.html"/);
  assert.match(sw, /caches\.match\(offlineFallback\)/);
});

test("el service worker limita su caché dinámica a GET del mismo origen", () => {
  assert.match(sw, /request\.method !== "GET"/);
  assert.match(sw, /url\.origin !== self\.location\.origin/);
});

test("la activación limpia versiones antiguas de la caché MVO", () => {
  assert.match(sw, /key\.startsWith\("mvo-shell-"\)/);
  assert.match(sw, /self\.clients\.claim\(\)/);
});
