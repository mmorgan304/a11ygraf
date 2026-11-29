# a11ygraf

a11ygraf is a static-analysis tool for finding accessibility barriers that can
appear when a UI component accepts accessibility attributes but does not pass
them through to the DOM element that needs them. It is designed to scan
TypeScript and TSX projects and visualize component call sites and their
boundaries.

The project contains:

- **ESLint plugin** — inspects component definitions and JSX call sites.
- **Runtime rules file** — defines which components and attributes are checked,
  how strict the checks are, and what findings say.
- **Graph visualizer dashboard** — displays the scan's component relationships
  and their pass, violation, or unverified status.

## What a11ygraf checks

a11ygraf follows accessibility-related props across a component boundary. For
example, a caller may provide `aria-label` to a custom input component, but the
component may fail to pass that value to an `<input>` or other appropriate DOM
target.

The analyzer distinguishes three outcomes:

- **Forwarded** — static analysis found the configured prop reaching an
  acceptable target.
- **Blocked** — analysis found a supported component boundary where the
  configured prop is not forwarded as required. This is reported as a
  violation or warning according to the rule severity.
- **Unverified** — the analyzer could not confidently resolve or inspect the
  boundary. Unverified results are shown separately and are not counted as
  confirmed violations.

The general and explicit prop-passthrough checks can follow individual props
through local function components, including renamed attributes, supported
spreads, namespace imports, re-exports, and TypeScript or JavaScript project
path aliases. They check the original prop's target requirements at the native
element. The specialized accessible-name checks use their existing separate
analysis and do not yet follow these multi-hop traces.

The analysis is static and intentionally conservative. Dynamic spreads,
unsupported wrappers or component shapes, third-party components, unresolved
imports, cycles, and ambiguous render branches can remain unverified. A pass
result is not a substitute for accessibility testing in a browser or assistive
technology.

## Requirements

- Node.js and npm.
- A TypeScript or TSX project to scan.
- The dashboard is optional; the CLI can report findings without it.

## Build and test this repository

From the repository root:

```sh
npm install
npm run build:plugin
npm test --workspace=packages/eslint-plugin-a11ygraf
```

Build the dashboard separately when needed:

```sh
npm run build:dashboard
```

## Scan a project

Run the scanner with a path to the project directory:

```sh
node packages/eslint-plugin-a11ygraf/bin/run-scan.cjs C:/path/to/project
```

If the target path is omitted, the current working directory is scanned:

```sh
node packages/eslint-plugin-a11ygraf/bin/run-scan.cjs
```

### Install a11ygraf in another repository

For local development, keep the a11ygraf checkout alongside the repository you
want to scan. From the directory that will contain both checkouts:

```sh
git clone https://github.com/mmorgan304/a11ygraf.git
cd a11ygraf
npm install
npm run build:plugin
```

From the root of your target repository, install the
plugin package as a development dependency:

```sh
npm install --save-dev ../a11ygraf/packages/eslint-plugin-a11ygraf
```

For a pnpm workspace root, run:

```sh
pnpm add --workspace-root --save-dev ../a11ygraf/packages/eslint-plugin-a11ygraf
```

This is a local-path dependency, so collaborators need the a11ygraf checkout
at the same relative path. For a shared installation, publish the package to a
registry and install it by package name.

### Configure ESLint

The plugin supports ESLint's flat config format. If ESLint and the TypeScript
parser are not already installed in the target project, add them as development
dependencies:

```sh
npm install --save-dev eslint @typescript-eslint/parser
```

Create `eslint.config.js` in the target repository root. This example applies
the plugin's recommended configuration to TypeScript and TSX files:

```js
import tsParser from "@typescript-eslint/parser";
import { configs } from "eslint-plugin-a11ygraf";

export default [
  {
    files: ["**/*.{ts,tsx}"],
    languageOptions: {
      parser: tsParser,
    },
    ...configs.recommended,
  },
];
```

The recommended config registers the plugin and enables
`a11ygraf/aria-passthrough` as an error. To set it up explicitly instead, import
the plugin and use `plugins: { a11ygraf }` with
`rules: { "a11ygraf/aria-passthrough": "error" }` in the same config object.
Then run ESLint from the target repository root, for example:

```sh
npx eslint .
```

The rule looks upward from each linted file for the nearest
`a11y-barrier-rules.json`; if none is found, it uses the rules packaged with
a11ygraf. The ESLint rule's configured severity controls its findings. Use the
a11ygraf scanner when you want each JSON rule's individual severity applied.

The installed package provides an `a11ygraf` executable. From the target
repository root, use npm to run it:

```sh
npm exec -- a11ygraf
npm exec -- a11ygraf --ui
```

Or add the repository's `node_modules/.bin` directory to your shell's `PATH`
to invoke `a11ygraf` or `a11ygraf --ui` directly. npm adds this directory
automatically when running package scripts, but not in a regular interactive
shell. For example, in PowerShell:

```powershell
$env:PATH = "$PWD\node_modules\.bin;$env:PATH"
a11ygraf --ui
```

Build the plugin again in the a11ygraf checkout after updating it. The scanner
looks for `a11y-barrier-rules.json` in the target repository; if none is
present, it uses the packaged rules.

By default, graph data is written to the a11ygraf checkout's dashboard. To
write it into the target repository instead, pass an output path relative to
the target repository's root:

```sh
npm exec -- a11ygraf --graph-output ./graph-data.json
```

The CLI scans `*.ts` and `*.tsx` source files, excluding conventional test files
(`*.test.*`, `*.spec.*`, and files under `test`, `tests`, or `__tests__`
directories). It prints findings by file, then reports the number of violations
and warnings. It also reports unverified-boundary counts separately.

### View the graph

Start the dashboard in another terminal from the repository root:

```sh
npm run dev
```

Then run a scan. After linting completes, the CLI explicitly writes the graph
to `packages/visualizer-dashboard/public/graph-data.json`. Open the dashboard
URL printed by the development server (usually `http://localhost:5173`).
Select **Needs testing** to see unverified component boundaries as a list with
their source paths and reasons. Use the reason filter to narrow the list; entries
with the same displayed reason are grouped even if different rules produced
them. These entries are not confirmed violations.
Use **Export displayed items as JSON** to download the current selection,
including original reasons and recorded incoming call sites when available.
Call-site line numbers are one-based; columns are zero-based. The report is
input for planning runtime tests, not a set of generated Playwright tests.
When available, expand a call site's **Prop trace** to see followed child
components and where analysis stopped. Traces are also included in the exported
call-site data.

In **All Nodes**, connected source files are arranged above the files they call
where possible. Click a file to expand its component nodes; cyclic relationships
are grouped in the same dependency layer, which may wrap across rows for large
graphs. Isolated files can be shown or hidden.
File nodes show counts for violations and components that need testing. Purple
indicates that testing is needed; files with both statuses also retain the red
violation indicator. Findings remain visible when isolated files are hidden.

Dashboard styles are in `packages/visualizer-dashboard/src/styles.css`.

To export the current graph's violations and items needing testing to a
benchmark CSV, run this from the a11ygraf repository root:

```sh
node export-benchmark-csv.mjs <repository-name> <path-to-graph-data.json> [output.csv] [--append]
```

The export replaces the output file (default `benchmark-results.csv`). The
ESLint, runtime test, confirmed barrier, and reviewer notes columns are left
blank for manual assessment; "needs testing" is not a confirmed violation.
Use `--append` to add another scan without replacing existing assessments; it
requires the existing CSV header to match the current format.

Alternatively, pass `--ui` to the scanner to ask it to open that URL after the
scan:

```sh
node packages/eslint-plugin-a11ygraf/bin/run-scan.cjs C:/path/to/project --ui
```

`--ui` asks the operating system to open the dashboard in its default browser
(Windows, macOS, or Linux with `xdg-open` available); it does not start the
dashboard server. If the browser cannot be opened automatically, open the URL
manually. A scan updates the repository's graph-data file by default, so keep
or copy any graph data you want to preserve before running another scan. Supply
`--graph-output` to write to a different path instead:

```sh
node packages/eslint-plugin-a11ygraf/bin/run-scan.cjs C:/path/to/project \
  --graph-output C:/path/to/graph-data.json
```

The scanner parses imported component files once per scan where possible and
reuses the parsed result. Cache entries are invalidated when the source file's
size or modification time changes.

## Runtime barrier rules

The scanner looks for `a11y-barrier-rules.json` at the root of the project being
scanned. It reads and validates the file at scan time, so a target project can
customize its rules without rebuilding a11ygraf. When no project rules file is
present, the packaged rules are used.

A project rules file **replaces** the packaged rule set; the two are not
merged. The top-level `rules` property must be an array. The packaged rules and
their defaults are in
[`src/a11y-barrier-rules.json`](./src/a11y-barrier-rules.json).

### Rule fields

Each rule supports:

- `id`: unique kebab-case identifier used as the ESLint rule ID.
- `name`: human-readable name used in graph details.
- `severity`: `"error"` or `"warning"`.
- `description` (optional): human-readable explanation of the rule.
- `match.componentPattern`: JavaScript regular expression matched against a
  component's JSX name.
- `match.triggerAttributes`: attribute names or prefix wildcard patterns such
  as `"aria-*"`.
- `match.excludeAttributes` (optional): matching attributes to ignore for this
  rule. Useful when a more specific rule handles them.
- `message`: report text. `{{tagName}}` and `{{matchedProps}}` are replaced
  with the matched component and triggering attributes.
- `evaluation.boundaryCheck` (optional):
  - `"restSpreadOrForwardRef"` (default): checks rest-prop or props-object
    forwarding, as well as explicitly bound triggering attributes.
  - `"explicitPropBinding"`: checks that each triggering attribute is bound to
    a target directly.
- `evaluation.requiredTargetProps` (optional): restricts explicit target checks
  to listed properties.
- `evaluation.definitionCheck` (optional):
  - `"restPropsPassthrough"` reports a definition-level failure when rest props
    do not reach a verified native target.
  - `"restPropsReview"` records an unverified graph node instead, recommending
    runtime accessibility testing without reporting a violation.
- `evaluation.targetRequirements` (optional): map attribute names to target
  requirements. Each entry can list allowed intrinsic `elements` and/or ARIA
  `roles`. If both are provided, a match in either list is accepted. If no
  entry is configured for a prop, no additional element or role restriction is
  applied.

  The packaged `missing-prop-passthrough` rule reports violations only for
  concrete call-site props. It uses `restPropsReview` to flag opaque or otherwise
  unverified definitions as needing runtime accessibility testing.

The scanner rejects malformed configurations with an error identifying the
invalid field. Component patterns are JavaScript regular expressions;
attribute patterns support exact names and a trailing `*` prefix wildcard.

### Example

This example checks `aria-label` on custom components and warns when the
attribute does not reach an `<input>` or a target with the `textbox` role:

```json
{
  "version": "1.0",
  "rules": [
    {
      "id": "input-label-passthrough",
      "name": "Input label passthrough",
      "severity": "warning",
      "description": "Ensure the accessible name reaches an input target.",
      "match": {
        "componentPattern": "^CustomInput$",
        "triggerAttributes": ["aria-label"]
      },
      "evaluation": {
        "boundaryCheck": "explicitPropBinding",
        "requiredTargetProps": ["aria-label"],
        "targetRequirements": {
          "aria-label": {
            "elements": ["input"],
            "roles": ["textbox"]
          }
        }
      },
      "message": "{{tagName}} does not forward {{matchedProps}} to an input target."
    }
  ]
}
```

## Using the ESLint plugin directly

Graph data is no longer written as a process-exit side effect. Call
`exportGraph(outputPath?)` after linting when using the plugin directly; the
CLI does this automatically.

## Repository layout

```text
packages/
  eslint-plugin-a11ygraf/
    bin/       CLI scanner
    src/       ESLint rule, configuration validation, and boundary analysis
    test/      Rule and CLI integration tests
  visualizer-dashboard/
    public/    Generated graph data
    src/       Graph visualizer UI
```

The package build compiles TypeScript from `src/` into `dist/`; the scanner
loads the compiled plugin from there.
