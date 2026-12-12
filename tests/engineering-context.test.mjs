import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildInventory, isSensitivePath } from "../tools/engineering/context.mjs";

test("inventory includes only department-scoped text files and hashes them", async () => {
  const root = await mkdtemp(join(tmpdir(), "mvo-context-"));
  try {
    await mkdir(join(root, "trading"), { recursive: true });
    await mkdir(join(root, "social"), { recursive: true });
    await writeFile(join(root, "trading", "scanner.py"), "print('safe')\n");
    await writeFile(join(root, "social", "agent.js"), "export const x = 1;\n");
    const result = await buildInventory(root, "trading");
    assert.equal(result.file_count, 1);
    assert.equal(result.files[0].path, "trading/scanner.py");
    assert.match(result.files[0].sha256, /^[a-f0-9]{64}$/);
    assert.equal(result.files[0].lines, 2);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("sensitive paths and symlink targets are excluded", async () => {
  assert.equal(isSensitivePath(".env"), true);
  assert.equal(isSensitivePath("supabase/.env.production"), true);
  assert.equal(isSensitivePath("private/credentials.json"), true);
  assert.equal(isSensitivePath("src/index.js"), false);
  const root = await mkdtemp(join(tmpdir(), "mvo-context-"));
  try {
    await mkdir(join(root, "docs"), { recursive: true });
    await writeFile(join(root, "docs", "guide.md"), "safe docs");
    await writeFile(join(root, ".env"), "SECRET=do-not-export");
    const result = await buildInventory(root, "platform");
    assert.equal(result.files.some(file => file.path === ".env"), false);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("rejects unknown departments", async () => {
  await assert.rejects(() => buildInventory(".", "unknown"), /Unsupported department/);
});
