import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(fileURLToPath(import.meta.url));
const [repoName, graphPath, ...options] = process.argv.slice(2);
const append = options.includes("--append");
const outputPaths = options.filter((option) => option !== "--append");
if (!repoName || !graphPath || outputPaths.length > 1 || options.filter((option) => option === "--append").length > 1) {
  console.error("Usage: node export-benchmark-csv.mjs <repository> <graph-data.json> [output.csv] [--append]");
  process.exit(1);
}

const graph = JSON.parse(fs.readFileSync(graphPath, "utf8"));
if (!Array.isArray(graph.nodes)) {
  throw new Error("Graph data must contain a nodes array.");
}

const findings = graph.nodes.filter(
  (node) => node.status === "violation" || node.status === "unverified"
);
const header = [
  "repository",
  "file_path",
  "component",
  "a11ygraf_assessment",
  "a11ygraf_reported_reason",
  "eslint_jsx_a11y_result",
  "runtime_test_result",
  "confirmed_accessibility_barrier",
  "reviewer_notes",
];
const csvField = (value) => `"${String(value).replace(/"/g, '""')}"`;
const rows = findings.map((node) => {
  const normalized = (node.filePath || "").replace(/\\/g, "/");
  const marker = `/${repoName}/`;
  const markerIndex = normalized.indexOf(marker);
  const cleanPath = markerIndex === -1
    ? normalized
    : normalized.slice(markerIndex + marker.length);

  return [
    repoName,
    cleanPath,
    node.label?.split(" (")[0] || node.id,
    node.status === "unverified" ? "needs testing" : "violation",
    node.failureReason || "",
    "",
    "",
    "",
    "",
  ].map(csvField).join(",");
});

const csvPath = outputPaths[0] || path.join(root, "benchmark-results.csv");
const headerLine = header.join(",");
if (append && fs.existsSync(csvPath)) {
  const existing = fs.readFileSync(csvPath, "utf8");
  if (existing.split(/\r?\n/, 1)[0] !== headerLine) {
    throw new Error("Cannot append: existing CSV header does not match the benchmark format.");
  }
  if (rows.length) {
    fs.appendFileSync(csvPath, `${existing.endsWith("\n") ? "" : "\n"}${rows.join("\n")}\n`, "utf8");
  }
} else {
  fs.writeFileSync(csvPath, [headerLine, ...rows].join("\n") + "\n", "utf8");
}
console.log(`${append ? "Appended" : "Wrote"} ${findings.length} findings for [${repoName}] to ${csvPath}`);
