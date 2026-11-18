// a11ygraf/benchmark/export-benchmark-csv.mjs
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoName = process.argv[2] || "cal.diy";
const graphPath = process.argv[3] || "./graph-data.json";
const csvPath = path.join(__dirname, "benchmark-results.csv");

const graph = JSON.parse(fs.readFileSync(graphPath, "utf-8"));
const violations = (graph.nodes || []).filter((n) => n.status === "violation");

const header =
  "repo,file_path,component,barrier_pattern,jsx_a11y_flagged,a11ygraf_flagged,runtime_verified,is_real_barrier,a11ygraf_outcome,jsx_a11y_outcome,notes\n";

if (!fs.existsSync(csvPath)) {
  fs.writeFileSync(csvPath, header);
}

const rows = violations.map((v) => {
  const normalized = (v.filePath || "").replace(/\\/g, "/");
  // Trim local machine prefix (e.g., keep everything after "/cal.diy/")
  const repoMarker = `/${repoName}/`;
  const cleanPath = normalized.includes(repoMarker)
    ? normalized.split(repoMarker)[1]
    : normalized;

  const compName = v.label?.split(" (")[0] || v.id;
  const reason = (v.failureReason || "").replace(/"/g, '""');
  return `"${repoName}","${cleanPath}","${compName}","","FALSE","TRUE","","","","","${reason}"`;
});

fs.appendFileSync(csvPath, rows.join("\n") + "\n");
console.log(`Appended ${rows.length} violations for [${repoName}] to ${csvPath}`);