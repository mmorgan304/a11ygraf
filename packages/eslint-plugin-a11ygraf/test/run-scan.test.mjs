import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const scannerPath = path.join(packageRoot, "bin", "run-scan.cjs");

test("CLI loads target rules and accepts warning severity", (t) => {
  const targetDir = fs.mkdtempSync(path.join(os.tmpdir(), "a11ygraf-cli-"));
  t.after(() => fs.rmSync(targetDir, { recursive: true, force: true }));

  fs.writeFileSync(
    path.join(targetDir, "a11y-barrier-rules.json"),
    JSON.stringify({
      version: "1.0",
      rules: [
        {
          id: "custom-data-passthrough",
          name: "Custom data passthrough",
          severity: "warning",
          match: {
            componentPattern: "^(CustomInput|ReviewInput)$",
            triggerAttributes: ["data-*"],
          },
          evaluation: {
            boundaryCheck: "restSpreadOrForwardRef",
            definitionCheck: "restPropsReview",
          },
          message: "{{tagName}} did not forward {{matchedProps}}",
        },
      ],
    })
  );
  fs.writeFileSync(
    path.join(targetDir, "fixture.tsx"),
    'function CustomInput({ id }: { id?: string }) { return <div id={id} />; } function ReviewInput({ ...props }) { return <DatePicker {...props} />; } function App() { return <CustomInput data-state="open" aria-label="Name" />; }'
  );
  fs.writeFileSync(
    path.join(targetDir, "fixture.spec.tsx"),
    'function CustomInput({ id }: { id?: string }) { return <div id={id} />; } function App() { return <CustomInput data-state="test" />; }'
  );

  const graphPath = path.join(targetDir, "output", "graph-data.json");
  const childEnv = { ...process.env };
  delete childEnv.A11YGRAF_DISABLE_GRAPH_EXPORT;
  const output = execFileSync(
    process.execPath,
    [scannerPath, targetDir, "--graph-output", graphPath],
    { encoding: "utf8", env: childEnv }
  );

  assert.match(output, /CustomInput did not forward data-state/);
  assert.equal((output.match(/CustomInput did not forward data-state/g) || []).length, 1);
  assert.match(output, /Completed\. 0 violation\(s\) and 1 warning\(s\) found\./);
  assert.match(output, /need additional runtime accessibility testing/);
  assert.match(output, /Graph data written to/);
  const graphData = JSON.parse(fs.readFileSync(graphPath, "utf8"));
  assert.ok(graphData.nodes.length > 0);
  assert.ok(graphData.edges.length > 0);
  const reviewNode = graphData.nodes.find((node) =>
    node.label.startsWith("ReviewInput")
  );
  assert.equal(reviewNode.status, "unverified");
  assert.match(
    reviewNode.failureReason,
    /No concrete caller-side failure was reported/
  );
  assert.match(
    reviewNode.failureReason,
    /could not confirm that rest props reach a verified native target/
  );
});
