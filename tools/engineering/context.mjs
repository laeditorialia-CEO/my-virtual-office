#!/usr/bin/env node
import { createHash } from "node:crypto";
import { readdir, readFile, lstat, mkdir, writeFile } from "node:fs/promises";
import { resolve, relative, extname, sep } from "node:path";
import { pathToFileURL } from "node:url";

const EXTENSIONS = new Set([".js", ".mjs", ".cjs", ".ts", ".tsx", ".jsx", ".json", ".md", ".yml", ".yaml", ".sql", ".py", ".html", ".css", ".toml", ".sh"]);
const BLOCKED = /(^|\/)(?:\.git|node_modules|\.next|dist|build|coverage|\.vercel|\.turbo|\.cache|vendor)(?:\/|$)|(^|\/)(?:\.env(?:\..*)?|.*\.(?:pem|key|p12|pfx|crt|cer)|credentials?\.(?:json|ya?ml)|secrets?\.(?:json|ya?ml)|id_rsa|id_ed25519)$/i;
const ROOTS = {
  platform: [".github/workflows", "docs", "tests", "tools", "worker", "supabase/functions", "supabase/migrations", "backend-adapter.js", "index.html", "sw.js"],
  social: [".github/workflows", "docs", "tests", "supabase/functions", "backend-adapter.js", "index.html"],
  kdp: [".github/workflows", "docs", "tests", "supabase/functions", "backend-adapter.js", "index.html"],
  youtube: [".github/workflows", "docs", "tests", "supabase/functions", "backend-adapter.js", "index.html"],
  trading: [".github/workflows", "docs", "tests", "trading", "supabase/functions", "backend-adapter.js", "index.html"],
  shared: [".github/workflows", "docs", "tests", "tools", "worker", "supabase/functions", "supabase/migrations", "trading", "backend-adapter.js", "index.html", "sw.js"]
};
const MAX_FILE_BYTES = 160_000;
const MAX_FILES = 1800;
const MAX_TOTAL_BYTES = 8_000_000;

export function isSensitivePath(path) {
  return BLOCKED.test(path.replaceAll(sep, "/"));
}

export async function buildInventory(root, department) {
  if (!Object.hasOwn(ROOTS, department)) throw new Error("Unsupported department");
  const files = [];
  let totalBytes = 0;
  async function visit(absPath) {
    const stat = await lstat(absPath);
    if (stat.isSymbolicLink()) return;
    if (stat.isDirectory()) {
      if (isSensitivePath(relative(root, absPath))) return;
      const entries = await readdir(absPath, { withFileTypes: true });
      for (const entry of entries) {
        if (files.length >= MAX_FILES || totalBytes >= MAX_TOTAL_BYTES) return;
        await visit(resolve(absPath, entry.name));
      }
      return;
    }
    const rel = relative(root, absPath).replaceAll(sep, "/");
    if (isSensitivePath(rel) || !EXTENSIONS.has(extname(rel).toLowerCase())) return;
    if (stat.size > MAX_FILE_BYTES || totalBytes + stat.size > MAX_TOTAL_BYTES) return;
    const bytes = await readFile(absPath);
    totalBytes += bytes.length;
    files.push({ path: rel, bytes: bytes.length, lines: bytes.toString("utf8").split("\\n").length, sha256: createHash("sha256").update(bytes).digest("hex") });
  }
  for (const item of ROOTS[department]) {
    const abs = resolve(root, item);
    try { await visit(abs); } catch (error) { if (error?.code !== "ENOENT") throw error; }
  }
  files.sort((a, b) => a.path.localeCompare(b.path));
  return { department, file_count: files.length, total_bytes: totalBytes, files };
}

async function main() {
  const args = process.argv.slice(2);
  const index = args.indexOf("--department");
  const department = index >= 0 ? args[index + 1] : "";
  if (!department) throw new Error("Usage: node tools/engineering/context.mjs --department <department>");
  const inventory = await buildInventory(process.cwd(), department);
  await mkdir("engineering-artifacts", { recursive: true });
  await writeFile("engineering-artifacts/context-manifest.json", JSON.stringify(inventory, null, 2) + "\\n", { flag: "wx" });
  console.log(JSON.stringify({ department, files: inventory.file_count, bytes: inventory.total_bytes, output: "engineering-artifacts/context-manifest.json" }));
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch((error) => { console.error("CONTEXT_BUILD_FAILED:", error.message); process.exit(1); });
}
