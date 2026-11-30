## a11ygraf

a11ygraf is a static-analysis tool for finding accessibility barriers
that can appear when a UI component accepts accessibility attributes but
does not pass them through to the DOM element that needs them. It is
designed to scan TypeScript and TSX projects and visualize component
call sites and their boundaries.

The project contains:

- **ESLint plugin** — inspects component definitions and JSX call sites.

- **Runtime rules file** — defines which components and attributes are
  checked, how strict the checks are, and what findings say.

- **Graph visualizer dashboard** — displays the scan’s component
  relationships and their pass, violation, or unverified status.

### Problem and scope

a11ygraf follows accessibility-related props across a component
boundary. For example, a caller may provide aria-label to a custom input
component, but the component may fail to pass that value to an \<input\>
or other appropriate DOM target.

The analyzer distinguishes three outcomes:

- **Forwarded** — static analysis found the configured prop reaching an
  acceptable target.

- **Blocked** — analysis found a supported component boundary where the
  configured prop is not forwarded as required. This is reported as a
  violation or warning according to the rule severity.

- **Unverified** — the analyzer could not confidently resolve or inspect
  the boundary. Unverified results are shown separately and are not
  counted as confirmed violations.

The general and explicit prop-passthrough checks can follow individual
props through local function components, including renamed attributes,
supported spreads, namespace imports, re-exports, TypeScript or
JavaScript project path aliases, and resolved local packages declared in
npm, Yarn, or pnpm workspaces. They check the original prop’s target
requirements at the native element. The specialized accessible-name
checks use their existing separate analysis and do not follow these
multi-hop traces.

The bundled rule set covers general accessibility-prop passthrough, ARIA
descriptions, button names, image alternative text, link names, control
labels, dialog names, and iframe titles. These checks are driven by
configured component-name patterns and triggering props; they are not a
general audit of every accessibility requirement.

The analysis is static and intentionally conservative. Dynamic spreads,
unsupported wrappers or component shapes, third-party components,
unresolved imports, cycles, and ambiguous render branches can remain
unverified. A pass result is not a substitute for accessibility testing
in a browser or with assistive technology.

### User manual

#### System requirements

- Node.js and npm. Node.js 24 is recommended; the installed ESLint
  dependency requires Node.js ^20.19.0, ^22.13.0, or \>=24.

- A TypeScript or TSX project to scan.

- A modern browser for the optional dashboard; the CLI can report
  findings without it. Opening the dashboard automatically on Linux
  requires xdg-open.

- a11ygraf is compatible with VSCode’s ESLint extension v3.0.34

#### Build and test this repository

From the repository root:

```
npm install\
npm run build:plugin\
npm test --workspace=packages/eslint-plugin-a11ygraf\
npm test --workspace=packages/visualizer-dashboard
```

Build the dashboard separately when needed:

```npm run build:dashboard```

#### Functionality demo

Create a directory named a11ygraf-demo next to the a11ygraf checkout and
add these two files. In a11ygraf-demo/example.tsx:

```
function BrokenWidget({ id }: { id?: string }) {
  return <div />;
}

function ExamplePage() {
  return <BrokenWidget id="example" />;
}

In a11ygraf-demo/uncertain.tsx:

function MysteryWidget({ ...props }: { "aria-label"?: string }) {
  return <ThirdParty {...props} />;
}

function AnotherPage() {
  return <MysteryWidget aria-label="Example" />;
}
```

ThirdParty is intentionally unresolved to demonstrate an unverified
result.

From the a11ygraf repository root, scan the directory and save the graph
to a separate file:

node packages/eslint-plugin-a11ygraf/bin/run-scan.cjs ../a11ygraf-demo
--graph-output ./demo-graph.json

The output includes the following finding (the scan and output paths
vary):
```
Findings in: example.tsx
└─ ❌ Violation at 6:10 -> Custom component 'BrokenWidget' receives
accessibility attributes (id), but its definition does not forward rest
props to underlying elements.

[a11ygraf] Completed. 1 violation(s) and 0 warning(s) found.
```
Start the dashboard with npm run dev, open the printed URL, and use
**Load graph-data.json** to load demo-graph.json. In **Violations**, the
caller file is connected to BrokenWidget by a red edge labeled \[id\].
Select the component to see its **Used by** panel: one file and one
direct JSX usage. **All Nodes** groups the same information by file;
click the file to expand it. In **Needs testing**, the scan records
unverified entries for MysteryWidget and ThirdParty, rather than
treating the uncertainty as a violation. Filter by reason, expand **Used
by** and the available **Prop trace**, and use **Export displayed items
as JSON** to download the selected entries and their call-site data.

To fix the example, change the return to \<div id={id} /\> and scan
again. The CLI reports zero violations; the unverified entries remain.
Refresh the dashboard and load the new graph. This verifies the specific
prop, not the entire component’s accessibility.

The sections below explain the other dashboard controls, ESLint
integration, and custom rule configuration information.

#### Scan an individual project

Run the scanner with a path to the project directory:
```
node packages/eslint-plugin-a11ygraf/bin/run-scan.cjs C:/path/to/project
```
If the target path is omitted, the current working directory is scanned:
```
node packages/eslint-plugin-a11ygraf/bin/run-scan.cjs
```
The scanner uses its own ESLint configuration rather than the target
project’s ESLint configuration. Its scan scope is the selected
directory: scanning only a UI package cannot enumerate usages in sibling
apps. To find those callers, scan the workspace root. Definitions
outside the scan directory may still be resolved when evaluating an
import, but their other callers are not enumerated.

#### Graph output

After scanning, a11ygraf writes graph-data.json if the analysis recorded
at least one graph node. This can happen even when there are no reported
violations. When running the scanner from the a11ygraf checkout without
--graph-output, the default location is
```packages/visualizer-dashboard/public/graph-data.json``` in that checkout.
The dashboard loads this file automatically.

The scanner prints Graph data written to ... with the output location
when it writes the file. A new export replaces the existing file at that
location. If no graph nodes were recorded, or
```A11YGRAF_DISABLE_GRAPH_EXPORT=1``` is set, no file is written and any
existing file is left unchanged.

Use --graph-output to choose another file:
```
node packages/eslint-plugin-a11ygraf/bin/run-scan.cjs C:/path/to/project
--graph-output ./results/graph-data.json
```
In this example, results/graph-data.json is relative to the directory
where you run the command, not the project being scanned. Missing output
directories are created. To view a graph saved elsewhere, use **Load
graph-data.json** in the dashboard.

When the plugin is installed in another project, the default path is
relative to the installed plugin and may not be the checkout’s dashboard
path. Use the printed location or specify --graph-output explicitly.

A completed scan reports violations and warnings but does not set a
failure exit code just because findings were reported. Configuration and
execution errors do set a failure exit code.

#### Install a11ygraf in another repository

For local development, keep the a11ygraf checkout alongside the
repository you want to scan. From the directory that will contain both
checkouts:
```
git clone https://github.com/mmorgan304/a11ygraf.git\
cd a11ygraf\
npm install\
npm run build:plugin
```
From the root of your target repository, install the plugin package as a
development dependency:
```
npm install --save-dev ../a11ygraf/packages/eslint-plugin-a11ygraf
```
For a pnpm workspace root, run:
```
pnpm add --workspace-root --save-dev
../a11ygraf/packages/eslint-plugin-a11ygraf
```
This is a local-path dependency, so collaborators need the a11ygraf
checkout at the same relative path. For a shared installation, publish
the package to a registry and install it by package name.

#### Configure ESLint

The plugin supports ESLint’s flat config format. If ESLint and the
TypeScript parser are not already installed in the target project, add
them as development dependencies:
```
npm install --save-dev eslint @typescript-eslint/parser
```
Create eslint.config.mjs in the target repository root. This example
applies the plugin’s recommended configuration to TypeScript and TSX
files:
```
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
a11ygraf/aria-passthrough as an error. To set it up explicitly instead,
import the plugin and use plugins: { a11ygraf } with rules: {
"a11ygraf/aria-passthrough": "error" } in the same config object. Then
run ESLint from the target repository root, for example:
```
npx eslint .
```
The rule looks upward from each linted file for the nearest
```a11y-barrier-rules.json```; if none is found, it uses the rules packaged
with a11ygraf. The ESLint rule’s configured severity controls its
findings. Use the a11ygraf scanner when you want each JSON rule’s
individual severity applied.

#### Install the a11ygraf executable

The installed package provides an a11ygraf executable. From the target
repository root, use npm to run it:
```
npm exec -- a11ygraf
npm exec -- a11ygraf --ui
```
Or, add the repository’s node_modules/.bin directory to your shell’s
PATH to invoke a11ygraf or a11ygraf --ui directly. npm adds this
directory automatically when running package scripts, but not in a
regular interactive shell. For example, in PowerShell:
```
$env:PATH = "\$PWD\node_modules\.bin;\$env:PATH"
a11ygraf --ui
```
Build the plugin in the a11ygraf checkout. The scanner looks for
a11y-barrier-rules.json in the target repository; if none is present, it
uses the packaged rules.

The default graph path is relative to the installed plugin’s location
and may not point to the checkout’s dashboard when installed in another
project. To write it into the target repository, invoke this from that
repository’s root:
```
npm exec -- a11ygraf --graph-output ./graph-data.json
```
The CLI scans \*.ts and \*.tsx source files, excluding conventional test
files (\*.test.\*, \*.spec.\*, and files under test, tests, or
__tests__ directories). It prints findings by file, then reports the
number of violations and warnings. It also reports unverified-boundary
counts separately.

#### View the graph

Start the dashboard in another terminal from the repository root:
```
npm run dev
```
Then run a scan using the checkout’s scanner. Unless --graph-output is
set, the CLI writes the graph to
```packages/visualizer-dashboard/public/graph-data.json```. Open the dashboard
URL printed by the development server (usually http://localhost:5173).
If the graph was written elsewhere, use **Load graph-data.json** to
select it.

##### Open the dashboard automatically

Pass --ui to the scanner to ask it to open the dashboard after the scan.
From the a11ygraf checkout:
```
node packages/eslint-plugin-a11ygraf/bin/run-scan.cjs C:/path/to/project
--ui
```
Or, from the target project’s root with the executable installed and on
your PATH:
```
a11ygraf --ui
```
You can also run the installed executable as ```npm exec -- a11ygraf --ui.```

--ui asks the operating system to open the dashboard in its default
browser (Windows, macOS, or Linux with xdg-open available); it does not
start the dashboard server. It opens http://localhost:5173; if Vite
selects another port or the browser cannot be opened automatically, use
the URL Vite prints. A scan updates the dashboard’s graph-data file by
default, so keep or copy any graph data you want to preserve before
running another scan. Supply --graph-output to write to a different path
instead:
```
node packages/eslint-plugin-a11ygraf/bin/run-scan.cjs C:/path/to/project \
  --graph-output C:/path/to/graph-data.json
```
The scanner parses imported component files once per scan where possible
and reuses the parsed result. Cache entries are invalidated when the
source file’s size or modification time changes.

##### Violations

Select **Violations** to see violation nodes and their directly
connected context, including caller files. Click a component node to
open its **Used by** panel.

<img width="951" height="623" alt="Screenshot 2026-11-29 203639" src="https://github.com/user-attachments/assets/1e62d2af-2ad5-42f6-a063-e2e1b7397a74" />

##### Needs testing

Select **Needs testing** to list unverified component boundaries, their
source paths, and reasons. These entries are not confirmed violations.

When available, expand a call site’s **Prop trace** to see followed
child components and where analysis stopped. Expand **Used by** to see
resolved direct usage
locations.

<img width="951" height="623" alt="Screenshot 2026-11-29 203357" src="https://github.com/user-attachments/assets/26786840-f767-4944-9bbe-5a9dec5f2076" />

##### Filter by reason

In **Needs testing**, use **Filter by reason** to narrow the list.
Entries with the same displayed reason are grouped even if different
rules produced them.

##### Export displayed items as JSON

In **Needs testing**, this button downloads the current selection,
including original reasons, recorded incoming call sites, and available
traces. In exported JSON, call-site line numbers are one-based and
columns are zero-based. The report supports runtime-test planning; it
does not generate Playwright tests.

##### All Nodes

Select **All Nodes** to see graph nodes grouped by source file. Click a
file to expand or collapse its nodes, and select a component to open
**Used by**. Connected files are arranged above the files they call
where possible. Cyclic relationships are grouped in the same dependency
layer, which may wrap across rows for large graphs.

File nodes show counts for violations and components that need testing.
Purple indicates that testing is needed; files with both statuses also
retain the red violation indicator. Dragging a file moves its expanded
members with it.

<img width="951" height="623" alt="Screenshot 2026-11-29 203420" src="https://github.com/user-attachments/assets/a7d130a2-bdd5-45a7-8046-fbaae6bbd4ab" />

##### Show Isolated Files / Hide Isolated Files

In **All Nodes**, use this button to show or hide isolated nodes.
Findings remain visible when isolated files are
hidden.

<img width="951" height="623" alt="Screenshot 2026-11-29 203450" src="https://github.com/user-attachments/assets/6e1b7d34-a98d-49d1-b052-e2a2a5db418e" />

##### Load graph-data.json

Use **Load graph-data.json** to select a graph JSON file from your
computer, such as one saved with --graph-output.

##### Reading and navigating the graph

Use the graph controls or mouse to zoom and pan; drag nodes to
reposition them. The minimap provides an overview and supports
navigation.

Nodes labeled **Caller file** identify a source file containing a
checked JSX call site; they do not rate the whole file’s accessibility
or mean it passed. The same file can also contain separately assessed
components. In graph data, these caller nodes have the internal status
neutral.

Connector colors describe each call site’s result, not the overall
component status: green means the checked values reach an appropriate
target, red means a value is blocked, and dashed orange means the result
needs testing. A component with a violation can therefore have both
green and red connectors.

##### Used by

The **Used by** panel lists resolved direct JSX usage locations and
counts distinct source files and call sites, even when those call sites
did not trigger a rule. The counts can help prioritize fixes, but they
are not counts of affected pages or routes: unresolved imports, indirect
usages, and excluded files are not included. Workspace package imports
must resolve through the project’s TypeScript configuration or installed
workspace links; third-party packages remain unverified. Displayed lines
and columns are one-based.

The visualizer displays source paths relative to their nearest package
root. Full paths remain in exported graph data. Paths without a recorded
matching package root are displayed unchanged.

Dashboard styles are in ```packages/visualizer-dashboard/src/styles.css```.

#### Runtime barrier rules

The scanner looks for a11y-barrier-rules.json at the root of the project
being scanned. It reads and validates the file at scan time, so a target
project can customize its rules without rebuilding a11ygraf. When no
project rules file is present, the packaged rules are used.

A project rules file **replaces** the packaged rule set; the two are not
merged. The top-level rules property must be an array. The packaged
rules and their defaults are in
[src/a11y-barrier-rules.json](http://./src/a11y-barrier-rules.json).

##### Rule fields

Each rule supports:

- ```id```: unique kebab-case identifier used as the ESLint rule ID.

- ```name```: human-readable name used in graph details.

- ```severity```: "error" or "warning".

- ```description``` (optional): human-readable explanation of the rule.

- ```match.componentPattern```: JavaScript regular expression matched against
  a component’s JSX name.

-``` match.triggerAttributes```: attribute names or prefix wildcard patterns
  such as "aria-\*".

- ```match.excludeAttributes``` (optional): matching attributes to ignore for
  this rule. Useful when a more specific rule handles them.

- ```message```: report text. ```{{tagName}}``` and ```{{matchedProps}}``` are replaced
  with the matched component and triggering attributes.

- ```evaluation.boundaryCheck``` (optional):

  - ```"restSpreadOrForwardRef"``` (default): checks rest-prop or props-object
    forwarding, as well as explicitly bound triggering attributes.

  - ```"explicitPropBinding"```: checks that each triggering attribute is
    bound to a target directly.

  - ```"discernibleButtonName"```, ```"imageAltPassthrough"```,
    ```"linkNamePassthrough"```, ```"controlLabelPassthrough"```,
    ```"dialogNamePassthrough"```, or ```"iframeTitlePassthrough"```: apply the
    corresponding specialized accessible-name or alternative-text check.

- ```evaluation.requiredTargetProps``` (optional): restricts the general
  passthrough checks to listed properties present at the call site.

- ```evaluation.definitionCheck``` (optional):

  - ```"restPropsPassthrough"``` reports a definition-level failure when rest
    props do not reach a verified native target.

  - ```"restPropsReview"``` records an unverified graph node instead,
    recommending runtime accessibility testing without reporting a
    violation.

- ```evaluation.targetRequirements``` (optional): map attribute names to
  target requirements. Each entry can list allowed intrinsic ```elements```
  and/or ARIA ```roles```. If both are provided, a match in either list is
  accepted. If no entry is configured for a prop, no additional element
  or role restriction is applied.

  The packaged ```missing-prop-passthrough``` rule reports violations only for
  concrete call-site props. It uses ```restPropsReview``` to flag opaque or
  otherwise unverified definitions as needing runtime accessibility
  testing.

The scanner rejects malformed configurations with an error identifying
the invalid field. Component patterns are JavaScript regular
expressions; attribute patterns support exact names and a trailing \*
prefix wildcard.

##### Example

This example checks aria-label on custom components and warns when the
attribute does not reach an \<input\> or a target with the textbox role:
```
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
#### Using the ESLint plugin directly

In a Node.js program using the plugin directly, call
exportGraph(outputPath?) after linting to write the accumulated graph;
the CLI does this automatically. The recommended ESLint preset enables
the aggregate analysis rule, but does not enable the CLI’s separate
usage-collection rule.

### Implementation manual

#### Functional requirements

The implementation must:

1.  Scan selected TypeScript and TSX files, validate configured rules,
    and report matching accessibility-prop boundary findings.

2.  Distinguish confirmed blocked props from forwarded and unverified
    cases; preserve uncertainty rather than treating it as a confirmed
    violation.

3.  Record component relationships, direct resolved usages, locations,
    and available traces in graph JSON.

4.  Present violations, contextual caller files, and unverified results;
    support navigating the graph, inspecting usages, and exporting
    testing data.

5.  Support a custom rules file and ESLint integration.

#### Conceptual design and control flow

The scanner parses source files with ESLint and the TypeScript parser.
Rule matching identifies candidate components and props; boundary
analysis resolves supported component definitions and checks rendered
targets. Results and resolved usages are collected in memory, then
exported to graph JSON. The dashboard reads that JSON independently of
the scanner.

<img width="2653" height="1972" alt="mermaid-diagram-2026-11-29-202351" src="https://github.com/user-attachments/assets/b093980b-7033-47aa-96f7-b664623305c2" />

The arrows summarize the principal execution paths, not every helper
import. The graph stores full source paths in identifiers and locations.
Package roots are display metadata; the dashboard formats paths without
rewriting graph data. Component node status is an aggregate of recorded
findings, while edge status describes the specific call-site analysis.

#### Application programs and code listing

The source files themselves are the code listing; their comments
describe the individual functions. The main entry points and
responsibilities are:

<table>
<colgroup>
<col style="width: 39%" />
<col style="width: 25%" />
<col style="width: 35%" />
</colgroup>
<thead>
<tr>
<th><p>Program or module</p></th>
<th><p>Called by</p></th>
<th><p>Responsibility / principal dependencies</p></th>
</tr>
</thead>
<tbody>
<tr>
<td><p><a href="http://./bin/run-scan.cjs">bin/run-scan.cjs</a></p></td>
<td><p>CLI user</p></td>
<td><p>Configures ESLint and plugin rules, scans, prints findings,
exports the graph, and optionally opens the dashboard.</p></td>
</tr>
<tr>
<td><p><a href="http://./src/index.ts">src/index.ts</a> and <a
href="http://./src/barrier-rule-config.ts">src/barrier-rule-config.ts</a></p></td>
<td><p>CLI or ESLint</p></td>
<td><p>Expose plugin entry points, validate rule definitions, and load
workspace configuration.</p></td>
</tr>
<tr>
<td><p><a
href="http://./src/barrier-reader.ts">src/barrier-reader.ts</a></p></td>
<td><p>ESLint</p></td>
<td><p>Matches rules to definitions and call sites, invokes boundary
analysis, reports failures, and records graph nodes and edges.</p></td>
</tr>
<tr>
<td><p><a
href="http://./src/boundary-analysis.ts">src/boundary-analysis.ts</a></p></td>
<td><p>Barrier reader</p></td>
<td><p>Coordinates component resolution and forwarding or
accessible-name checks.</p></td>
</tr>
<tr>
<td><p><a
href="http://./src/imported-component.ts">src/imported-component.ts</a></p></td>
<td><p>Boundary and usage readers</p></td>
<td><p>Resolves supported local imports, exports, aliases, and workspace
packages; caches parsed components.</p></td>
</tr>
<tr>
<td><p><a
href="http://./src/prop-forwarding-analysis.ts">src/prop-forwarding-analysis.ts</a></p>
<p><a
href="http://./src/accessible-name-analysis.ts">src/accessible-name-analysis.ts</a></p></td>
<td><p>Boundary analysis</p></td>
<td><p>Evaluate prop forwarding and specialized accessible-name checks,
respectively.</p></td>
</tr>
<tr>
<td><p><a href="http://./src/jsx-props.ts">src/jsx-props.ts</a></p>
<p><a
href="http://./src/component-analysis-utils.ts">src/component-analysis-utils.ts</a></p></td>
<td><p>Analysis modules</p></td>
<td><p>Provide JSX attribute, binding, and syntax-tree helpers.</p></td>
</tr>
<tr>
<td><p><a
href="http://./src/usage-reader.ts">src/usage-reader.ts</a></p>
<p><a
href="http://./src/graph-exporter.ts">src/graph-exporter.ts</a></p></td>
<td><p>CLI / ESLint rules</p></td>
<td><p>Collect resolved direct usages and graph findings; summarize and
export JSON.</p></td>
</tr>
<tr>
<td><p><a
href="http://../visualizer-dashboard/src/components/GraphVisualizer.tsx">GraphVisualizer.tsx</a></p></td>
<td><p>Dashboard app</p></td>
<td><p>Loads graph data, coordinates controls and selection, and renders
the graph or testing list.</p></td>
</tr>
<tr>
<td><p><a
href="http://../visualizer-dashboard/src/components/graphLayout.ts">graphLayout.t</a>s</p>
<p><a
href="http://../visualizer-dashboard/src/components/layoutAlgorithms.ts">layoutAlgorithms.ts</a></p>
<p><a
href="http://../visualizer-dashboard/src/components/graphLabels.ts">graphLabels.ts</a></p></td>
<td><p>Graph visualizer</p></td>
<td><p>Filter and construct the visible graph, position nodes, and
format node labels.</p></td>
</tr>
<tr>
<td><p><a
href="http://../visualizer-dashboard/src/components/NeedsTestingList.tsx">NeedsTestingList.tsx</a></p>
<p><a
href="http://../visualizer-dashboard/src/components/UsedBy.tsx">UsedBy.tsx</a></p>
<p><a
href="http://../visualizer-dashboard/src/components/pathDisplay.ts">pathDisplay.ts</a></p></td>
<td><p>Graph visualizer / testing list</p></td>
<td><p>Present unverified findings, direct usages, traces, and
display-only paths.</p></td>
</tr>
</tbody>
</table>

Other dashboard entry points, toolbar code, styles, and tests are in
[packages/visualizer-dashboard](http://../visualizer-dashboard/). The
full plugin source and tests are in [src/](http://./src/) and
[test/](http://./test/).

#### Generation, maintenance, and testing

Use the [build and test
commands](#_69e193315ef475b06acb0c67bac69e85449c3ff) from the repository
root. The plugin build compiles TypeScript and its rule JSON from ```src/```
into ```dist/```; the scanner loads the compiled plugin. The dashboard build
compiles TypeScript alongside the source and produces a Vite build.
Rebuild the relevant package after source changes.

The plugin tests exercise rule matching, configuration validation,
component resolution, forwarding, and CLI scans. Dashboard tests
exercise layout, filtering, display paths, usage details, and report
output. Automated tests use fixtures; they do not prove accessibility in
a running application. Follow up findings and unverified cases with
browser, keyboard, and assistive-technology testing.

When changing a rule, update the packaged JSON and validation or
analyzer code as needed, add focused tests, and rebuild the plugin. When
changing the graph shape, keep the exporter, dashboard types, display
logic, and export consumers consistent. Team assignments and
project-report contributions should be documented by the project team
rather than inferred from the source.
