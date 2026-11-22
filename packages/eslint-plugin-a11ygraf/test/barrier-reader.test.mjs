import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import * as parser from "@typescript-eslint/parser";
import * as a11ygrafModule from "../dist/index.js";
import { parse } from "@typescript-eslint/parser";
import { Linter } from "eslint";
import {
  createConfiguredPlugin,
  defaultRulesConfig,
  validateRulesConfig,
} from "../dist/index.js";
import {
  checkComponentPassthrough,
  getTriggeredProps,
  resolveAndEvaluateImportedComponent,
} from "../dist/barrier-reader.js";
import { getGraphSummary, recordNode } from "../dist/graph-exporter.js";

process.env.A11YGRAF_DISABLE_GRAPH_EXPORT = "1";

let fixtureDirectory;

beforeEach(async () => {
  fixtureDirectory = await mkdtemp(
    path.join(process.cwd(), "a11ygraf-test-")
  );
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

function findNode(node, type) {
  if (!node || typeof node !== "object") return undefined;
  if (node.type === type) return node;
  for (const value of Object.values(node)) {
    if (Array.isArray(value)) {
      for (const child of value) {
        const found = findNode(child, type);
        if (found) return found;
      }
    } else if (value && typeof value === "object") {
      const found = findNode(value, type);
      if (found) return found;
    }
  }
}

function verifyPackagedRule(source, ruleId) {
  const configuredPlugin = createConfiguredPlugin(defaultRulesConfig);
  const linter = new Linter();
  return linter.verify(
    source,
    [
      {
        files: ["**/*.tsx"],
        languageOptions: {
          parser,
          parserOptions: {
            ecmaVersion: 2022,
            sourceType: "module",
            ecmaFeatures: { jsx: true },
          },
        },
        plugins: { a11ygraf: configuredPlugin },
        rules: { [`a11ygraf/${ruleId}`]: "error" },
      },
    ],
    { filename: path.join(process.cwd(), "button-name.tsx") }
  );
}

function verifyAllPackagedRules(source) {
  const configuredPlugin = createConfiguredPlugin(defaultRulesConfig);
  const rules = Object.fromEntries(
    defaultRulesConfig.rules.map((rule) => [
      `a11ygraf/${rule.id}`,
      "error",
    ])
  );
  const linter = new Linter();
  return linter.verify(
    source,
    [
      {
        files: ["**/*.tsx"],
        languageOptions: {
          parser,
          parserOptions: {
            ecmaVersion: 2022,
            sourceType: "module",
            ecmaFeatures: { jsx: true },
          },
        },
        plugins: { a11ygraf: configuredPlugin },
        rules,
      },
    ],
    { filename: path.join(process.cwd(), "button-name.tsx") }
  );
}

test("classifies a rest-props spread to JSX as forwarded", () => {
  const component = getFunction(
    "function CustomInput({ ...props }) { return <input {...props} />; }",
    "CustomInput"
  );

  assert.equal(checkComponentPassthrough(component, ["aria-label"]).status, "forwarded");
});

test("does not count a rest-props spread to an opaque compound component as forwarding", () => {
  const component = getFunction(
    "function Header({ ...headerProps }) { return <Primitive.Item {...headerProps} />; }",
    "Header"
  );

  assert.equal(checkComponentPassthrough(component, []).status, "blocked");
});

test("forwards the actual destructured value to a DOM attribute", () => {
  const component = getFunction(
    "function CustomInput({ id }) { return <div id={id} />; }",
    "CustomInput"
  );

  assert.equal(checkComponentPassthrough(component, ["id"]).status, "forwarded");
});

test("forwards the actual value from an object props parameter", () => {
  const component = getFunction(
    "function CustomInput(props) { return <input aria-label={props['aria-label']} />; }",
    "CustomInput"
  );

  assert.equal(
    checkComponentPassthrough(component, ["aria-label"]).status,
    "forwarded"
  );
});

test("does not mistake a hard-coded attribute for forwarding the input value", () => {
  const component = getFunction(
    "function CustomInput({ id }) { return <div id=\"fixed\" />; }",
    "CustomInput"
  );

  assert.equal(checkComponentPassthrough(component, ["id"]).status, "blocked");
});

test("requires htmlFor to reach a label element", () => {
  const forwarded = getFunction(
    "function CustomLabel({ htmlFor }) { return <label htmlFor={htmlFor} />; }",
    "CustomLabel"
  );
  const misplaced = getFunction(
    "function CustomLabel({ htmlFor }) { return <div htmlFor={htmlFor} />; }",
    "CustomLabel"
  );

  const targetRequirements = {
    boundaryCheck: "restSpreadOrForwardRef",
    targetRequirements: { htmlFor: { elements: ["label"] } },
  };
  assert.equal(
    checkComponentPassthrough(forwarded, ["htmlFor"], targetRequirements).status,
    "forwarded"
  );
  assert.equal(
    checkComponentPassthrough(misplaced, ["htmlFor"], targetRequirements).status,
    "blocked"
  );
});

test("respects a later hard-coded attribute that overwrites a spread value", () => {
  const component = getFunction(
    "function CustomInput({ ...props }) { return <div {...props} id=\"fixed\" />; }",
    "CustomInput"
  );

  assert.equal(checkComponentPassthrough(component, ["id"]).status, "blocked");
});

test("respects a later spread that overwrites an earlier hard-coded attribute", () => {
  const component = getFunction(
    "function CustomInput({ ...props }) { return <div id=\"fixed\" {...props} />; }",
    "CustomInput"
  );

  assert.equal(checkComponentPassthrough(component, ["id"]).status, "forwarded");
});

test("keeps an unresolved same-name value expression unverified", () => {
  const component = getFunction(
    "function CustomInput({ id }) { return <div id={normalizeId(id)} />; }",
    "CustomInput"
  );

  assert.equal(checkComponentPassthrough(component, ["id"]).status, "unverified");
});

test("does not mistake an unrelated object spread for forwarding a prop", () => {
  const component = getFunction(
    "function CustomInput(props) { const otherProps = {}; return <div {...otherProps} />; }",
    "CustomInput"
  );

  assert.equal(checkComponentPassthrough(component, ["id"]).status, "unverified");
});

test("does not accept an attribute forwarded only to another custom component", () => {
  const component = getFunction(
    "function CustomInput({ ...props }) { return <DesignInput {...props} />; }",
    "CustomInput"
  );

  assert.equal(checkComponentPassthrough(component, ["id"]).status, "unverified");
});

test("explicit binding requires an interactive target from rule configuration", () => {
  const component = getFunction(
    "function CustomInput({ 'aria-describedby': description }) { return <div role=\"textbox\" aria-describedby={description} />; }",
    "CustomInput"
  );

  assert.equal(
    checkComponentPassthrough(
      component,
      ["aria-describedby"],
      {
        boundaryCheck: "explicitPropBinding",
        requiredTargetProps: ["aria-describedby", "aria-errormessage"],
        targetRequirements: {
          "aria-describedby": {
            elements: ["input", "button"],
            roles: ["textbox", "button"],
          },
        },
      }
    ).status,
    "forwarded"
  );
  assert.equal(
    checkComponentPassthrough(
      component,
      ["aria-describedby"],
      {
        boundaryCheck: "explicitPropBinding",
        targetRequirements: {
          "aria-describedby": { elements: ["input"] },
        },
      }
    ).status,
    "blocked"
  );
});

test("does not count a non-interactive element as an explicit binding target", () => {
  const component = getFunction(
    "function CustomInput({ 'aria-describedby': description }) { return <div aria-describedby={description} />; }",
    "CustomInput"
  );

  assert.equal(
    checkComponentPassthrough(component, ["aria-describedby"], {
      boundaryCheck: "explicitPropBinding",
      requiredTargetProps: ["aria-describedby"],
      targetRequirements: {
        "aria-describedby": {
          elements: ["input", "button"],
          roles: ["textbox", "button"],
        },
      },
    }).status,
    "blocked"
  );
});

test("accepts a null branch when every rendered branch forwards the prop", () => {
  const component = getFunction(
    "function CustomInput({ ...props }) { return hidden ? null : <input {...props} />; }",
    "CustomInput"
  );

  assert.equal(
    checkComponentPassthrough(component, ["aria-label"]).status,
    "forwarded"
  );
});

test("classifies non-JSX factory rendering as unverified", () => {
  const component = getFunction(
    "function CustomInput(props) { return createElement('input', props); }",
    "CustomInput"
  );

  assert.equal(
    checkComponentPassthrough(component, ["aria-label"]).status,
    "unverified"
  );
});

test("extracts accessibility keys from an inline JSX spread", () => {
  const ast = parse(
    "const element = <CustomInput {...{ 'aria-label': 'Name', className: 'field' }} />;",
    { jsx: true, loc: true, range: true }
  );
  const openingElement = findNode(ast, "JSXOpeningElement");

  assert.deepEqual(
    getTriggeredProps(
      openingElement.attributes,
      ["id", "aria-*"],
      null
    ),
    { matchedProps: ["aria-label"], hasUnknownSpread: false }
  );
});

test("excludes configured attributes from a general rule's triggers", () => {
  const ast = parse(
    'const element = <CustomInput id="field" aria-describedby="hint" aria-label="Name" />;',
    { jsx: true, loc: true, range: true }
  );
  const openingElement = findNode(ast, "JSXOpeningElement");

  assert.deepEqual(
    getTriggeredProps(
      openingElement.attributes,
      ["id", "aria-*"],
      null,
      ["aria-describedby"]
    ),
    { matchedProps: ["id", "aria-label"], hasUnknownSpread: false }
  );
});

test("marks an unresolved JSX spread as potentially containing accessibility props", () => {
  const ast = parse("const element = <CustomInput {...props} />;", {
    jsx: true,
    loc: true,
    range: true,
  });
  const openingElement = findNode(ast, "JSXOpeningElement");

  assert.deepEqual(
    getTriggeredProps(openingElement.attributes, ["id", "aria-*"], null),
    { matchedProps: [], hasUnknownSpread: true }
  );
});

test("extracts accessibility keys from a statically declared spread object", () => {
  const ast = parse(
    "const attributes = { 'aria-label': 'Name' }; const element = <CustomInput {...attributes} />;",
    { jsx: true, loc: true, range: true }
  );
  const openingElement = findNode(ast, "JSXOpeningElement");
  const variableDeclarator = findNode(ast, "VariableDeclarator");
  const scope = {
    variables: [
      {
        name: "attributes",
        defs: [{ node: variableDeclarator }],
      },
    ],
    upper: null,
  };

  assert.deepEqual(
    getTriggeredProps(openingElement.attributes, ["id", "aria-*"], scope),
    { matchedProps: ["aria-label"], hasUnknownSpread: false }
  );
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

test("does not report native button names outside a custom component boundary", () => {
  const messages = verifyPackagedRule(
    'function App() { return <><button /><div role="button" /><button aria-label="" /><button><svg /></button><button>Save</button><button aria-label="Close" /><button aria-label={label} /></>; }',
    "missing-button-name"
  );

  assert.equal(messages.length, 0);
});

test("accepts a custom button wrapper that forwards its accessible name", () => {
  const messages = verifyPackagedRule(
    `function IconButton({ "aria-label": label }) {
      return <button aria-label={label} />;
    }
    function App() {
      return <><IconButton /><IconButton aria-label="" /><IconButton aria-label="Close" /></>;
    }`,
    "missing-button-name"
  );

  assert.equal(messages.length, 0);
});

test("reports a naming prop swallowed by a custom button wrapper", () => {
  const messages = verifyPackagedRule(
    `function IconButton({ disabled }) {
      return <button disabled={disabled} />;
    }
    function App() {
      return <IconButton aria-label="Close" />;
    }`,
    "missing-button-name"
  );

  assert.equal(messages.length, 1);
  assert.match(messages[0].message, /IconButton/);
});

test("does not report opaque rest-prop definitions without a concrete caller prop", () => {
  const messages = verifyPackagedRule(
    `const InputOption: React.FC<any> = ({
      isDisabled,
      isFocused,
      isSelected,
      children,
      innerProps,
      ...rest
    }) => {
      const props = { ...innerProps };
      return (
        <components.Option
          {...rest}
          isDisabled={isDisabled}
          isFocused={isFocused}
          isSelected={isSelected}
          innerProps={props}
        >
          <input type="checkbox" checked={isSelected} readOnly />
          {children}
        </components.Option>
      );
    };`,
    "missing-prop-passthrough"
  );

  assert.equal(messages.length, 0, JSON.stringify(messages));
});

test("reports a caller-supplied accessibility prop dropped by a wrapper", () => {
  const messages = verifyPackagedRule(
    `function SearchInput({ value }) {
      return <input value={value} />;
    }
    function App() {
      return <SearchInput aria-label="Search" />;
    }`,
    "missing-prop-passthrough"
  );

  assert.equal(messages.length, 1, JSON.stringify(messages));
  assert.match(messages[0].message, /aria-label/);
});

test("does not claim an accessibility prop is dropped at an opaque widget boundary", () => {
  const messages = verifyPackagedRule(
    `function Calendar({ ...props }) {
      return <DatePicker {...props} />;
    }
    function App() {
      return <Calendar aria-label="Available dates" />;
    }`,
    "missing-prop-passthrough"
  );

  assert.equal(messages.length, 0, JSON.stringify(messages));
});

test("tracks opaque definition-only boundaries as needing runtime testing", () => {
  const before = getGraphSummary().unverified;
  const messages = verifyPackagedRule(
    `function DatePickerReviewCandidate({ ...props }) {
      return <DatePicker {...props} />;
    }`,
    "missing-prop-passthrough"
  );
  const after = getGraphSummary().unverified;

  assert.equal(messages.length, 0, JSON.stringify(messages));
  assert.ok(after > before);
});

test("does not report typed closed tab props as an open rest-props API", () => {
  const messages = verifyPackagedRule(
    `type HorizontalTabItemProps = { name: string };
    interface VerticalTabItemProps { name: string }
    function HorizontalTabItem({ name, ...props }: HorizontalTabItemProps) {
      return <a>{name}</a>;
    }
    function VerticalTabItem({ name, ...props }: VerticalTabItemProps) {
      return <a>{name}</a>;
    }`,
    "missing-prop-passthrough"
  );

  assert.equal(messages.length, 0, JSON.stringify(messages));
});

test("deduplicates general and specialized name-boundary reports", () => {
  const messages = verifyAllPackagedRules(
    `function IconButton({ disabled }) {
      return <button disabled={disabled} />;
    }
    function App() {
      return <IconButton aria-label="Close" />;
    }`
  );

  assert.equal(messages.length, 1, JSON.stringify(messages));
  assert.equal(messages[0].ruleId, "a11ygraf/missing-button-name");
});

test("keeps the general report when its specialized rule is disabled", () => {
  const messages = verifyPackagedRule(
    `function IconButton({ disabled }) {
      return <button disabled={disabled} />;
    }
    function App() {
      return <IconButton aria-label="Close" />;
    }`,
    "missing-prop-passthrough"
  );

  assert.equal(messages.length, 1);
  assert.match(messages[0].message, /aria-label/);
});

test("keeps general passthrough reports for other props", () => {
  const messages = verifyAllPackagedRules(
    `function IconButton({ disabled }) {
      return <button disabled={disabled} />;
    }
    function App() {
      return <IconButton aria-label="Close" id="close" />;
    }`
  );

  assert.equal(messages.length, 2, JSON.stringify(messages));
  assert.deepEqual(
    messages.map((message) => message.ruleId).sort(),
    [
      "a11ygraf/missing-button-name",
      "a11ygraf/missing-prop-passthrough",
    ]
  );
  const passthroughMessage = messages.find(
    (message) => message.ruleId === "a11ygraf/missing-prop-passthrough"
  );
  assert.match(passthroughMessage.message, /id/);
  assert.doesNotMatch(passthroughMessage.message, /aria-label/);
});

test("recognizes text children forwarded through a custom button wrapper", () => {
  const messages = verifyPackagedRule(
    `function TextButton({ children }) {
      return <div role={"button"}>{children}</div>;
    }
    function App() {
      return <><TextButton /><TextButton>{null}</TextButton><TextButton>Save</TextButton></>;
    }`,
    "missing-button-name"
  );

  assert.equal(messages.length, 0);
});

test("reports text children swallowed by a custom button wrapper", () => {
  const messages = verifyPackagedRule(
    `function TextButton({ disabled }) {
      return <button disabled={disabled} />;
    }
    function App() {
      return <TextButton>Save</TextButton>;
    }`,
    "missing-button-name"
  );

  assert.equal(messages.length, 1);
  assert.match(messages[0].message, /TextButton/);
});

test("tracks image alternative text across custom image wrappers", () => {
  const forwarded = verifyPackagedRule(
    `function AvatarImage({ altText }) {
      return <img alt={altText} />;
    }
    function App() {
      return <><AvatarImage altText="Profile photo" /><AvatarImage altText="" /></>;
    }`,
    "missing-img-alt"
  );
  const swallowed = verifyPackagedRule(
    `function AvatarImage({ src }) {
      return <img src={src} />;
    }
    function App() {
      return <AvatarImage alt="Profile photo" />;
    }`,
    "missing-img-alt"
  );

  assert.equal(forwarded.length, 0);
  assert.equal(swallowed.length, 1);
});

test("tracks accessible names and children across custom link wrappers", () => {
  const forwarded = verifyPackagedRule(
    `function AppLink({ label }) {
      return <a><span>{label}</span></a>;
    }
    function App() {
      return <AppLink label="Documentation" />;
    }`,
    "missing-link-name"
  );
  const swallowed = verifyPackagedRule(
    `function AppLink({ href }) {
      return <a href={href} />;
    }
    function App() {
      return <AppLink aria-label="Documentation" />;
    }`,
    "missing-link-name"
  );

  assert.equal(forwarded.length, 0);
  assert.equal(swallowed.length, 1);
});

test("does not report a dropped aria-label when a tab link keeps its visible name", () => {
  const messages = verifyAllPackagedRules(
    `function HorizontalTabItem({ name }) {
      return <Link><span>{translate(name)}</span></Link>;
    }
    function App() {
      return <HorizontalTabItem name="Settings" aria-label="Settings tab" />;
    }`
  );

  assert.equal(messages.length, 0, JSON.stringify(messages));
});

test("reports a SettingsToggle whose title is not associated with its switch", () => {
  const messages = verifyPackagedRule(
    `type SettingsToggleProps = { title: string };
    function SettingsToggle({ title }: SettingsToggleProps) {
      return <><Switch /><span>{title}</span></>;
    }`,
    "missing-control-label"
  );

  assert.equal(messages.length, 1, JSON.stringify(messages));
  assert.match(messages[0].message, /SettingsToggle/);
});

test("deduplicates definition-level dialog-name and general passthrough reports", () => {
  const messages = verifyAllPackagedRules(
    `type CommandDialogProps = React.ComponentProps<typeof Dialog>;
    function CommandDialog({ children, ...props }: CommandDialogProps) {
      return <Dialog {...props}><DialogContent>{children}</DialogContent></Dialog>;
    }`
  );

  assert.equal(messages.length, 1, JSON.stringify(messages));
  assert.equal(messages[0].ruleId, "a11ygraf/missing-dialog-name");
});

test("tracks custom label props across form-control wrappers", () => {
  const forwarded = verifyPackagedRule(
    `function SearchInput({ label }) {
      return <label>{label}<input /></label>;
    }
    function SearchField({ label, id }) {
      return <><label htmlFor={id}>{label}</label><input id={id} /></>;
    }
    function App() {
      return <><SearchInput label="Search" /><SearchField id="query" label="Query" /></>;
    }`,
    "missing-control-label"
  );
  const swallowed = verifyPackagedRule(
    `function SearchInput({ disabled }) {
      return <input disabled={disabled} />;
    }
    function App() {
      return <SearchInput label="Search" />;
    }`,
    "missing-control-label"
  );

  assert.equal(forwarded.length, 0);
  assert.equal(swallowed.length, 1);
});

test("tracks accessible names across custom dialog wrappers", () => {
  const forwarded = verifyPackagedRule(
    `function ConfirmDialog({ labelText }) {
      return <div role="dialog" aria-label={labelText} />;
    }
    function App() {
      return <ConfirmDialog labelText="Confirm changes" />;
    }`,
    "missing-dialog-name"
  );
  const swallowed = verifyPackagedRule(
    `function ConfirmDialog({ children }) {
      return <div role="dialog">{children}</div>;
    }
    function App() {
      return <ConfirmDialog label="Confirm changes" />;
    }`,
    "missing-dialog-name"
  );

  assert.equal(forwarded.length, 0);
  assert.equal(swallowed.length, 1);
});

test("tracks iframe titles across custom frame wrappers", () => {
  const forwarded = verifyPackagedRule(
    `function VideoFrame({ title }) {
      return <iframe title={title} />;
    }
    function App() {
      return <VideoFrame title="Product tour" />;
    }`,
    "missing-iframe-title"
  );
  const swallowed = verifyPackagedRule(
    `function VideoFrame({ src }) {
      return <iframe src={src} />;
    }
    function App() {
      return <VideoFrame title="Product tour" />;
    }`,
    "missing-iframe-title"
  );

  assert.equal(forwarded.length, 0);
  assert.equal(swallowed.length, 1);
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

test("refreshes cached imported components when their source changes", async () => {
  const callerPath = path.join(fixtureDirectory, "caller.tsx");
  await writeFile(callerPath, "");
  const componentPath = path.join(fixtureDirectory, "CustomInput.tsx");
  await writeFile(
    componentPath,
    "export function CustomInput({ id }) { return <div />; }"
  );

  const blocked = resolveAndEvaluateImportedComponent(
    callerPath,
    "./CustomInput",
    "CustomInput",
    ["id"]
  );
  assert.equal(blocked.status, "blocked");

  await writeFile(
    componentPath,
    "export function CustomInput({ id }) { return <div id={id} />; }"
  );
  const forwarded = resolveAndEvaluateImportedComponent(
    callerPath,
    "./CustomInput",
    "CustomInput",
    ["id"]
  );
  assert.equal(forwarded.status, "forwarded");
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

test("runtime rule configuration controls JSX matching and severity", () => {
  const runtimeConfig = {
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
  };
  const plugin = createConfiguredPlugin(runtimeConfig);
  const linter = new Linter();
  const messages = linter.verify(
    "function CustomInput({ id }) { return <div id={id} />; } function App() { return <CustomInput data-state=\"open\" aria-label=\"Name\" />; }",
    [
      {
        files: ["**/*.tsx"],
        languageOptions: {
          parser,
          parserOptions: {
            ecmaVersion: 2022,
            sourceType: "module",
            ecmaFeatures: { jsx: true },
          },
        },
        plugins: { a11ygraf: plugin },
        rules: { "a11ygraf/custom-data-passthrough": "warn" },
      },
    ],
    { filename: path.join(process.cwd(), "runtime.tsx") }
  );

  assert.equal(messages.length, 1);
  assert.equal(
    messages[0].ruleId,
    "a11ygraf/custom-data-passthrough",
    JSON.stringify(messages)
  );
  assert.equal(messages[0].severity, 1);
  assert.equal(messages[0].message, "CustomInput did not forward data-state");
});

test("legacy ESLint rule loads target workspace rules at lint time", async () => {
  await writeFile(
    path.join(fixtureDirectory, "a11y-barrier-rules.json"),
    JSON.stringify({
      version: "1.0",
      rules: [
        {
          id: "custom-data-passthrough",
          name: "Custom data passthrough",
          severity: "error",
          match: {
            componentPattern: "^CustomInput$",
            triggerAttributes: ["data-*"],
          },
          message: "{{tagName}} swallowed {{matchedProps}}",
        },
      ],
    })
  );
  const linter = new Linter();
  const messages = linter.verify(
    'function CustomInput({ id }) { return <div id={id} />; } function App() { return <CustomInput data-state="open" />; }',
    [
      {
        files: ["**/*.tsx"],
        languageOptions: {
          parser,
          parserOptions: {
            ecmaVersion: 2022,
            sourceType: "module",
            ecmaFeatures: { jsx: true },
          },
        },
        plugins: { a11ygraf: a11ygrafModule },
        rules: { "a11ygraf/aria-passthrough": "error" },
      },
    ],
    { filename: path.join(fixtureDirectory, "fixture.tsx") }
  );

  assert.equal(messages.length, 1, JSON.stringify(messages));
  assert.equal(messages[0].ruleId, "a11ygraf/aria-passthrough");
  assert.equal(messages[0].message, "CustomInput swallowed data-state");
});

test("runtime rule configuration controls the definition-level audit", () => {
  const plugin = createConfiguredPlugin({
    version: "1.0",
    rules: [
      {
        id: "custom-definition-audit",
        name: "Custom definition audit",
        severity: "error",
        match: {
          componentPattern: "^AuditInput$",
          triggerAttributes: ["aria-*"],
        },
        evaluation: { definitionCheck: "restPropsPassthrough" },
        message: "{{tagName}} drops {{matchedProps}}",
      },
    ],
  });
  const linter = new Linter();
  const messages = linter.verify(
    "function AuditInput({ ...props }) { return <input />; } function OtherInput({ ...props }) { return <input />; }",
    [
      {
        files: ["**/*.tsx"],
        languageOptions: {
          parser,
          parserOptions: {
            ecmaVersion: 2022,
            sourceType: "module",
            ecmaFeatures: { jsx: true },
          },
        },
        plugins: { a11ygraf: plugin },
        rules: { "a11ygraf/custom-definition-audit": "error" },
      },
    ],
    { filename: path.join(process.cwd(), "definitions.tsx") }
  );

  assert.equal(messages.length, 1);
  assert.equal(messages[0].ruleId, "a11ygraf/custom-definition-audit");
  assert.equal(messages[0].message, "AuditInput drops rest props (...props)");
});

test("validates malformed runtime rule files with actionable errors", () => {
  assert.throws(
    () =>
      validateRulesConfig({
        rules: [
          {
            id: "broken-rule",
            name: "Broken",
            severity: "error",
            match: {
              componentPattern: "[",
              triggerAttributes: ["aria-*"],
            },
            message: "broken",
          },
        ],
      }),
    /componentPattern is not a valid regular expression/
  );
});

test("applies the default evaluator when a rule omits evaluation options", () => {
  const [rule] = validateRulesConfig({
    rules: [
      {
        id: "default-evaluator",
        name: "Default evaluator",
        severity: "error",
        match: {
          componentPattern: "^CustomInput$",
          triggerAttributes: ["aria-*"],
        },
        message: "Failed",
      },
    ],
  }).rules;

  assert.equal(rule.evaluation.boundaryCheck, "restSpreadOrForwardRef");
});
