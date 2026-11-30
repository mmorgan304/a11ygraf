# a11ygraf

a11ygraf is a static-analysis tool for finding accessibility barriers caused
when TypeScript and TSX components fail to pass accessibility-related props to
appropriate rendered elements. It includes an ESLint plugin, configurable
rules, a scanner, and a graph visualizer.

The bundled rules cover general prop passthrough, ARIA descriptions, button and
link names, image alternative text, control labels, dialog names, and iframe
titles. Checks depend on configured component-name patterns and triggering
props; they are not a complete accessibility audit.

Results distinguish **forwarded**, **blocked**, and **unverified** boundaries.
Unverified means the analyzer could not determine the result, not that it
found a violation. Dynamic code, unresolved imports, third-party components,
and ambiguous render paths can require manual testing. A pass is not a
substitute for browser, keyboard, or assistive-technology testing.

## Requirements

- Node.js and npm. Node.js 24 is recommended; the ESLint dependency requires
  Node.js `^20.19.0`, `^22.13.0`, or `>=24`.
- A TypeScript or TSX project to scan.
- A modern browser for the optional dashboard.
- a11ygraf is compatible with VSCode's ESLint plugin v3.0.34

## Get started

From the a11ygraf repository root:

```sh
npm install
npm run build:plugin
node packages/eslint-plugin-a11ygraf/bin/run-scan.cjs C:/path/to/project
```

Omit the project path to scan the current working directory. The scanner uses
its own ESLint configuration and excludes conventional test files and test
directories. Scan the workspace root to find callers in sibling packages;
scanning only a UI package cannot enumerate usages outside it.

The scanner prints findings and counts. Findings alone do not produce a
nonzero exit code; configuration and execution errors do.

### Graph output

When at least one graph node is recorded, the checkout's scanner writes
`packages/visualizer-dashboard/public/graph-data.json` and prints its location.
An export replaces the existing file. If no nodes are recorded, or
`A11YGRAF_DISABLE_GRAPH_EXPORT=1` is set, no file is written and any existing
file remains unchanged.

To select another output file:

```sh
node packages/eslint-plugin-a11ygraf/bin/run-scan.cjs C:/path/to/project --graph-output ./results/graph-data.json
```

Relative output paths are resolved from the directory where the command is
run, not the scan target. With an installed plugin, the default path is relative
to that installation and may not be the checkout's dashboard path; use the
printed location or specify `--graph-output`.

### Visualize results

Start the dashboard from the a11ygraf repository root:

```sh
npm run dev
```

Open the URL Vite prints, usually `http://localhost:5173`. The dashboard loads
the default graph automatically; use **Load graph-data.json** for a graph
saved elsewhere. Refresh the dashboard or reload the file after a scan.

- **Violations** shows findings and their connected callers.
- **Needs testing** lists unverified boundaries; filter by reason, inspect
  available prop traces, or export displayed entries as JSON.
- **All Nodes** groups graph nodes by file; expand files and show or hide
  isolated nodes. Findings remain visible when isolated files are hidden.
- Click a component or expand **Used by** to see resolved direct JSX usages.
  These counts are source locations, not confirmed pages or routes; unresolved,
  indirect, and excluded usages are not counted.

Green, red, and dashed orange connectors represent forwarded, blocked, and
unverified call sites respectively. A component with a violation can have both
green and red connectors. **Caller file** identifies a source file containing
a checked call site, not an accessibility rating for the whole file.
Displayed paths are relative to their nearest recorded package root when
available; graph data retains full paths.

To ask the scanner to open the dashboard after scanning:

```sh
node packages/eslint-plugin-a11ygraf/bin/run-scan.cjs C:/path/to/project --ui
```

The installed executable supports `a11ygraf --ui` (or
`npm exec -- a11ygraf --ui`). `--ui` opens `http://localhost:5173` but does
not start the dashboard server. It uses the default browser on Windows and
macOS, or `xdg-open` on Linux. If Vite uses another port or opening fails, use
the URL Vite prints.

## Install in another project

With the a11ygraf checkout alongside the target project, install the built
plugin from the target project's root:

```sh
npm install --save-dev ../a11ygraf/packages/eslint-plugin-a11ygraf
```

For a pnpm workspace root:

```sh
pnpm add --workspace-root --save-dev ../a11ygraf/packages/eslint-plugin-a11ygraf
```

This local-path dependency requires collaborators to have the checkout at the
same relative path. From the target project, run:

```sh
npm exec -- a11ygraf --graph-output ./graph-data.json
```

## Configure ESLint

Install ESLint and the TypeScript parser in the target project if needed:

```sh
npm install --save-dev eslint @typescript-eslint/parser
```

Create `eslint.config.mjs` in the target project's root:

```js
import tsParser from "@typescript-eslint/parser";
import { configs } from "eslint-plugin-a11ygraf";

export default [
  {
    files: ["**/*.{ts,tsx}"],
    languageOptions: { parser: tsParser },
    ...configs.recommended,
  },
];
```

Run `npx eslint .` from the target project. The recommended config registers
the plugin and enables `a11ygraf/aria-passthrough` as an error. Alternatively,
import the default plugin and configure `plugins: { a11ygraf }` and
`rules: { "a11ygraf/aria-passthrough": "error" }` explicitly.

The aggregate rule looks upward from each linted file for the nearest
`a11y-barrier-rules.json`; otherwise it uses the bundled rules. ESLint controls
the aggregate rule's severity. The a11ygraf scanner instead applies each JSON
rule's severity and independently collects direct JSX usages. When using the
plugin programmatically, call `exportGraph(outputPath?)` after linting to
export the accumulated graph.

## Custom rules

Place `a11y-barrier-rules.json` in the scan root to replace the bundled rule
set. The scanner validates it at scan time; rebuilding the plugin is not
required. See the [bundled rules](./src/a11y-barrier-rules.json) for examples.

Each rule has an `id`, `name`, `severity` (`error` or `warning`), `match`,
and `message`. `match.componentPattern` is a JavaScript regular expression;
`triggerAttributes` and optional `excludeAttributes` accept exact names or
trailing-wildcard prefixes such as `aria-*`. Messages can use `{{tagName}}`
and `{{matchedProps}}`.

The optional `evaluation.boundaryCheck` selects `restSpreadOrForwardRef`
(the default), `explicitPropBinding`, or one of `discernibleButtonName`,
`imageAltPassthrough`, `linkNamePassthrough`, `controlLabelPassthrough`,
`dialogNamePassthrough`, and `iframeTitlePassthrough`.
`requiredTargetProps` restricts general passthrough checks to listed matched
props. `targetRequirements` maps props to acceptable intrinsic `elements`
and/or ARIA `roles`; either can satisfy a requirement. `definitionCheck` can
be `restPropsPassthrough` to report blocked rest props or `restPropsReview` to
record an unverified result. Invalid configurations produce an error.

For example, this rule warns if `aria-label` does not reach an input or a
target with the `textbox` role:

```json
{
  "version": "1.0",
  "rules": [
    {
      "id": "input-label-passthrough",
      "name": "Input label passthrough",
      "severity": "warning",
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

## Development

From the repository root:

```sh
npm run build:plugin
npm run build:dashboard
npm test --workspace=packages/eslint-plugin-a11ygraf
npm test --workspace=packages/visualizer-dashboard
```

The plugin's [source](./src/) contains rule validation, component resolution,
boundary analysis, usage collection, and graph export. The
[dashboard](../visualizer-dashboard/) renders graph and testing views. The
plugin build emits `dist/`; the dashboard build compiles TypeScript alongside
its source and creates a Vite build. Rebuild the relevant package after source
changes.
