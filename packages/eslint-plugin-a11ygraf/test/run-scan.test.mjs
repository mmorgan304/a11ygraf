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

test("CLI records call-site edge statuses for matching and conflicting prop overrides", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "a11ygraf-prop-values-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.writeFileSync(path.join(root, "icon.tsx"), [
    'export function Icon({ ...props }) { return <svg {...props} aria-hidden />; }',
    'export function Wrapper({ ...props }) { return <Icon {...props} />; }',
  ].join("\n"));
  fs.writeFileSync(path.join(root, "caller.tsx"), [
    'import { Icon, Wrapper } from "./icon";',
    'export function App({ current }) { return <>',
    '<Icon aria-hidden="true" />',
    '<Icon aria-hidden="true" aria-current={current} />',
    '<Icon aria-hidden="false" aria-current={current} />',
    '<Wrapper aria-hidden="true" aria-current={current} />',
    '<Wrapper aria-hidden="false" aria-current={current} />',
    '</>; }',
  ].join("\n"));
  const output = path.join(root, "graph.json");
  const env = { ...process.env };
  delete env.A11YGRAF_DISABLE_GRAPH_EXPORT;
  execFileSync(process.execPath, [scannerPath, root, "--graph-output", output], { env, encoding: "utf8" });
  const graph = JSON.parse(fs.readFileSync(output, "utf8"));
  const callerId = `${path.join(root, "caller.tsx")}::Caller`;
  const edges = graph.edges.filter((edge) => edge.source === callerId &&
    edge.id.includes("missing-prop-passthrough"));
  assert.deepEqual(edges.map(({ line, passthroughStatus }) => [line, passthroughStatus]), [
    [3, "forwarded"],
    [4, "forwarded"],
    [5, "swallowed"],
    [6, "forwarded"],
    [7, "swallowed"],
  ]);
});

test("CLI resolves workspace exports and records direct usages independently of rule triggers", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "a11ygraf-workspace-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const ui = path.join(root, "packages", "ui");
  const app = path.join(root, "apps", "web");
  const external = path.join(root, "vendor", "external");
  fs.mkdirSync(ui, { recursive: true });
  fs.mkdirSync(app, { recursive: true });
  fs.mkdirSync(external, { recursive: true });
  fs.mkdirSync(path.join(root, "node_modules", "@fixture"), { recursive: true });
  fs.writeFileSync(path.join(root, "package.json"), JSON.stringify({ workspaces: ["packages/*", "apps/*"] }));
  fs.writeFileSync(path.join(app, "package.json"), JSON.stringify({ name: "@fixture/web" }));
  fs.writeFileSync(path.join(root, "tsconfig.json"), JSON.stringify({
    compilerOptions: { module: "ESNext", moduleResolution: "bundler", jsx: "react-jsx" },
  }));
  fs.writeFileSync(path.join(ui, "package.json"), JSON.stringify({
    name: "@fixture/ui", version: "1.0.0", exports: { "./form": "./index.ts" },
  }));
  fs.writeFileSync(path.join(ui, "index.ts"), 'export { SettingsToggle } from "./toggle";');
  fs.writeFileSync(path.join(ui, "toggle.tsx"),
    'export function SettingsToggle({ title, "aria-label": label }) { return <input aria-label={label} />; }');
  fs.writeFileSync(path.join(external, "package.json"), JSON.stringify({
    name: "@fixture/external", version: "1.0.0", exports: "./index.tsx",
  }));
  fs.writeFileSync(path.join(external, "index.tsx"), 'export function External() { return <div />; }');
  fs.symlinkSync(ui, path.join(root, "node_modules", "@fixture", "ui"), "junction");
  fs.symlinkSync(external, path.join(root, "node_modules", "@fixture", "external"), "junction");
  fs.writeFileSync(path.join(app, "one.tsx"), [
    'import { SettingsToggle as Toggle } from "@fixture/ui/form";',
    'import { External } from "@fixture/external";',
    'export function Page() { return <><Toggle title="Label" /><Toggle aria-label="OK" /><Toggle /><External /></>; }',
  ].join("\n"));
  fs.writeFileSync(path.join(app, "two.tsx"), [
    'import * as ui from "@fixture/ui/form";',
    'export function Page() { return <ui.SettingsToggle />; }',
  ].join("\n"));
  fs.writeFileSync(path.join(root, "a11y-barrier-rules.json"), JSON.stringify({
    rules: [{
      id: "missing-control-label",
      name: "Missing Control Label",
      severity: "error",
      match: { componentPattern: "^(SettingsToggle|Toggle)$", triggerAttributes: ["title", "aria-label"] },
      evaluation: { boundaryCheck: "controlLabelPassthrough" },
      message: "{{tagName}} did not forward {{matchedProps}}",
    }],
  }));

  const output = path.join(root, "graph.json");
  const env = { ...process.env };
  delete env.A11YGRAF_DISABLE_GRAPH_EXPORT;
  execFileSync(process.execPath, [scannerPath, root, "--graph-output", output], { env, encoding: "utf8" });
  const graph = JSON.parse(fs.readFileSync(output, "utf8"));
  assert.ok(graph.packageRoots.includes(fs.realpathSync(ui)));
  assert.ok(graph.packageRoots.includes(fs.realpathSync(app)));
  const componentId = `${fs.realpathSync(path.join(ui, "toggle.tsx"))}::SettingsToggle`;
  const component = graph.nodes.find((node) => node.id === componentId);
  assert.equal(component?.status, "violation");
  const usages = graph.usages.filter((usage) => usage.componentId === componentId);
  assert.equal(usages.length, 4);
  assert.deepEqual(new Set(usages.map((usage) => path.basename(usage.filePath))), new Set(["one.tsx", "two.tsx"]));
  assert.ok(usages.every((usage) => usage.line > 0 && usage.column >= 0));
  assert.ok(!graph.usages.some((usage) => usage.componentId.includes("external")));

  fs.writeFileSync(path.join(root, "package.json"), "{}");
  fs.writeFileSync(path.join(root, "pnpm-workspace.yaml"), 'packages:\n  - "packages/*"\n  - "apps/*"\n');
  execFileSync(process.execPath, [scannerPath, root, "--graph-output", output], { env, encoding: "utf8" });
  const pnpmGraph = JSON.parse(fs.readFileSync(output, "utf8"));
  assert.equal(pnpmGraph.nodes.find((node) => node.id === componentId)?.status, "violation");
  assert.equal(pnpmGraph.usages.filter((usage) => usage.componentId === componentId).length, 4);
  assert.ok(!pnpmGraph.usages.some((usage) => usage.componentId.includes("external")));

  fs.writeFileSync(path.join(root, "pnpm-workspace.yaml"), "packages: [");
  assert.throws(
    () => execFileSync(process.execPath, [scannerPath, root, "--graph-output", output], { env, encoding: "utf8", stdio: "pipe" }),
    (error) => {
      assert.match(error.stderr, /Invalid workspace manifest/);
      return true;
    }
  );
});
