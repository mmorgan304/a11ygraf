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
            componentPattern: "^CustomInput$",
            triggerAttributes: ["data-*"],
          },
          evaluation: { boundaryCheck: "restSpreadOrForwardRef" },
          message: "{{tagName}} did not forward {{matchedProps}}",
        },
      ],
    })
  );
  fs.writeFileSync(
    path.join(targetDir, "fixture.tsx"),
    'function CustomInput({ id }: { id?: string }) { return <div id={id} />; } function App() { return <CustomInput data-state="open" aria-label="Name" />; }'
  );

  const output = execFileSync(process.execPath, [scannerPath, targetDir], {
    encoding: "utf8",
    env: { ...process.env, A11YGRAF_DISABLE_GRAPH_EXPORT: "1" },
  });

  assert.match(output, /CustomInput did not forward data-state/);
  assert.match(output, /Completed\. 0 violation\(s\) and 1 warning\(s\) found\./);
});
