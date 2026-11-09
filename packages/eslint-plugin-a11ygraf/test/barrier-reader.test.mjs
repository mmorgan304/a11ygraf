import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { parse } from "@typescript-eslint/parser";
import {
  checkComponentPassthrough,
  resolveAndEvaluateImportedComponent,
} from "../dist/barrier-reader.js";
import { getGraphSummary, recordNode } from "../dist/graph-exporter.js";

let fixtureDirectory;

beforeEach(async () => {
  fixtureDirectory = await mkdtemp(path.join(os.tmpdir(), "a11ygraf-test-"));
});

afterEach(async () => {
  await rm(fixtureDirectory, { recursive: true, force: true });
});

function getFunction(source, name) {
  const ast = parse(source, { jsx: true, loc: true, range: true });
  return ast.body.find(
    (node) => node.type === "FunctionDeclaration" && node.id?.name === name
  );
}

test("classifies a rest-props spread to JSX as forwarded", () => {
  const component = getFunction(
    "function CustomInput({ ...props }) { return <input {...props} />; }",
    "CustomInput"
  );

  assert.equal(checkComponentPassthrough(component, ["aria-label"]).status, "forwarded");
});

test("classifies a render branch that drops rest props as blocked", () => {
  const component = getFunction(
    "function CustomInput({ ...props }) { if (disabled) return <input />; return <input {...props} />; }",
    "CustomInput"
  );

  assert.equal(checkComponentPassthrough(component, ["aria-label"]).status, "blocked");
});

test("classifies an unsupported component definition as unverified", () => {
  const wrappedDefinition = {
    type: "VariableDeclarator",
    id: { type: "Identifier", name: "CustomInput" },
    init: {
      type: "CallExpression",
      callee: { type: "Identifier", name: "memo" },
      arguments: [{ type: "Identifier", name: "CustomInputImplementation" }],
    },
  };

  assert.equal(checkComponentPassthrough(wrappedDefinition, ["id"]).status, "unverified");
});

test("tracks unverified boundaries separately from violations", () => {
  recordNode({
    id: "test::blocked",
    label: "Blocked",
    type: "component",
    filePath: "test.tsx",
    status: "violation",
  });
  recordNode({
    id: "test::unknown",
    label: "Unknown",
    type: "component",
    filePath: "test.tsx",
    status: "unverified",
  });

  assert.deepEqual(getGraphSummary(), { violations: 1, unverified: 1 });
});

test("classifies an unresolved import as unverified", async () => {
  const callerPath = path.join(fixtureDirectory, "caller.tsx");
  await writeFile(callerPath, "");

  const result = resolveAndEvaluateImportedComponent(
    callerPath,
    "./missing",
    "CustomInput",
    ["aria-label"]
  );

  assert.equal(result.status, "unverified");
  assert.match(result.reason, /could not be resolved/);
});

test("evaluates a resolved imported component", async () => {
  const callerPath = path.join(fixtureDirectory, "caller.tsx");
  await writeFile(callerPath, "");
  await writeFile(
    path.join(fixtureDirectory, "CustomInput.tsx"),
    "export function CustomInput({ ...props }) { return <input {...props} />; }"
  );

  const result = resolveAndEvaluateImportedComponent(
    callerPath,
    "./CustomInput",
    "CustomInput",
    ["aria-label"]
  );

  assert.equal(result.status, "forwarded");
});

test("classifies an imported component parse failure as unverified", async () => {
  const callerPath = path.join(fixtureDirectory, "caller.tsx");
  await writeFile(callerPath, "");
  await writeFile(
    path.join(fixtureDirectory, "CustomInput.tsx"),
    "export function CustomInput( {"
  );

  const result = resolveAndEvaluateImportedComponent(
    callerPath,
    "./CustomInput",
    "CustomInput",
    ["aria-label"]
  );

  assert.equal(result.status, "unverified");
  assert.match(result.reason, /could not be parsed/);
});
