import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("../export-benchmark-csv.mjs", import.meta.url));

test("exports violations and unverified findings with empty manual assessments", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "a11ygraf-benchmark-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const graphPath = path.join(dir, "graph.json");
  const outputPath = path.join(dir, "benchmark.csv");
  fs.writeFileSync(graphPath, JSON.stringify({
    nodes: [
      { id: "one", label: "Button (Button.tsx)", filePath: "C:\\work\\sample\\src\\Button.tsx", status: "violation", failureReason: 'Missing "name", check it' },
      { id: "two", label: "Widget (Widget.tsx)", filePath: "C:\\work\\sample\\src\\Widget.tsx", status: "unverified", failureReason: "Cannot verify" },
      { id: "three", status: "pass" },
      { id: "four", status: "neutral" },
    ],
  }));
  fs.writeFileSync(outputPath, "old incompatible data");
  execFileSync(process.execPath, [script, "sample", graphPath, outputPath]);
  assert.equal(fs.readFileSync(outputPath, "utf8"), [
    "repository,file_path,component,a11ygraf_assessment,a11ygraf_reported_reason,eslint_jsx_a11y_result,runtime_test_result,confirmed_accessibility_barrier,reviewer_notes",
    '"sample","src/Button.tsx","Button","violation","Missing ""name"", check it","","","",""',
    '"sample","src/Widget.tsx","Widget","needs testing","Cannot verify","","","",""',
    "",
  ].join("\n"));
  execFileSync(process.execPath, [script, "sample", graphPath, outputPath, "--append"]);
  const appended = fs.readFileSync(outputPath, "utf8");
  assert.equal(appended.split("\n").length - 1, 5);
  assert.equal((appended.match(/repository,file_path/g) || []).length, 1);
});

test("rejects malformed graph data without overwriting existing results", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "a11ygraf-benchmark-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const graphPath = path.join(dir, "graph.json");
  const outputPath = path.join(dir, "benchmark.csv");
  fs.writeFileSync(graphPath, "{}");
  fs.writeFileSync(outputPath, "existing results");
  const result = spawnSync(process.execPath, [script, "sample", graphPath, outputPath], { encoding: "utf8" });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /nodes array/);
  assert.equal(fs.readFileSync(outputPath, "utf8"), "existing results");
});

test("refuses to append to a CSV with a different header", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "a11ygraf-benchmark-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const graphPath = path.join(dir, "graph.json");
  const outputPath = path.join(dir, "benchmark.csv");
  fs.writeFileSync(graphPath, '{"nodes":[]}');
  fs.writeFileSync(outputPath, "old header\nexisting results\n");
  const result = spawnSync(process.execPath, [script, "sample", graphPath, outputPath, "--append"], { encoding: "utf8" });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /header does not match/);
  assert.equal(fs.readFileSync(outputPath, "utf8"), "old header\nexisting results\n");
});
