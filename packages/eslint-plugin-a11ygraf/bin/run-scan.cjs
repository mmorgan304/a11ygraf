#!/usr/bin/env node

const { ESLint } = require("eslint");
const tsParser = require("@typescript-eslint/parser");
const path = require("path");
const fs = require("fs");
const { exec } = require("child_process");

const rawArgs = process.argv.slice(2);
let showUI = false;
let targetDir = ".";
let targetProvided = false;
let graphOutputArg;

for (let index = 0; index < rawArgs.length; index += 1) {
  const arg = rawArgs[index];
  if (arg === "--ui") {
    showUI = true;
  } else if (arg === "--graph-output") {
    graphOutputArg = rawArgs[index + 1];
    if (!graphOutputArg || graphOutputArg.startsWith("--")) {
      throw new Error('--graph-output requires a file path');
    }
    index += 1;
  } else if (arg.startsWith("--graph-output=")) {
    graphOutputArg = arg.slice("--graph-output=".length);
    if (!graphOutputArg) {
      throw new Error('--graph-output requires a file path');
    }
  } else if (arg.startsWith("--")) {
    throw new Error(`Unknown option "${arg}"`);
  } else if (!targetProvided) {
    targetDir = arg;
    targetProvided = true;
  } else {
    throw new Error(`Unexpected argument "${arg}"`);
  }
}

const DASHBOARD_URL = "http://localhost:5173";

/** Opens the dashboard URL with the operating system's default browser. */
function openBrowser(url) {
  const startCmd =
    process.platform === "win32"
      ? `start "" "${url}"`
      : process.platform === "darwin"
      ? `open "${url}"`
      : `xdg-open "${url}"`;

  exec(startCmd, (err) => {
    if (err) {
      console.error(`[a11ygraf] Could not automatically open browser: ${err.message}`);
    }
  });
}

/** Configures the plugin, scans the target project, reports findings, and exports its graph. */
async function run() {
  const invocationDir = process.cwd();
  const absoluteTarget = path.resolve(targetDir);
  process.chdir(absoluteTarget);

  const pluginPath = path.resolve(__dirname, "../dist/index.js");
  const pluginModule = require(pluginPath);
  const graphOutputPath = graphOutputArg
    ? path.resolve(invocationDir, graphOutputArg)
    : undefined;

  const customRulesPath = path.join(absoluteTarget, "a11y-barrier-rules.json");
  const rulesPath = fs.existsSync(customRulesPath)
    ? customRulesPath
    : path.resolve(__dirname, "../dist/a11y-barrier-rules.json");
  let barrierRules;
  try {
    barrierRules = pluginModule.validateRulesConfig(
      JSON.parse(fs.readFileSync(rulesPath, "utf-8"))
    );
  } catch (error) {
    throw new Error(
      `Invalid accessibility rules file "${rulesPath}": ${
        error instanceof Error ? error.message : String(error)
      }`
    );
  }
  const plugin = pluginModule.createConfiguredPlugin(barrierRules);
  const configuredRules = Object.fromEntries(
    barrierRules.rules.map((rule) => [
      `a11ygraf/${rule.id}`,
      rule.severity === "warning" ? "warn" : "error",
    ])
  );

  const eslint = new ESLint({
    cwd: absoluteTarget,
    overrideConfigFile: true,
    overrideConfig: [
      {
        ignores: [
          "**/*.test.ts",
          "**/*.test.tsx",
          "**/*.spec.ts",
          "**/*.spec.tsx",
          "**/__tests__/**",
          "**/test/**",
          "**/tests/**",
        ],
      },
      {
        files: ["**/*.ts", "**/*.tsx"],
        languageOptions: {
          parser: tsParser,
          parserOptions: {
            ecmaVersion: 2022,
            sourceType: "module",
            ecmaFeatures: { jsx: true },
          },
        },
        plugins: {
          a11ygraf: plugin,
          "a11ygraf-usage": { rules: { collect: pluginModule.usageRule } },
        },
        rules: { ...configuredRules, "a11ygraf-usage/collect": "warn" },
      },
    ],
  });

  console.log(`[a11ygraf] Scanning: ${absoluteTarget}`);
  pluginModule.clearImportedComponentCache();
  const results = await eslint.lintFiles(["**/*.{ts,tsx}"]);

  let violations = 0;
  let warnings = 0;
  results.forEach((result) => {
    const a11yMsgs = result.messages.filter((m) => m.ruleId && m.ruleId.startsWith("a11ygraf/"));
    if (a11yMsgs.length > 0) {
      violations += a11yMsgs.filter((message) => message.severity === 2).length;
      warnings += a11yMsgs.filter((message) => message.severity === 1).length;
      console.log(`\nFindings in: ${path.relative(absoluteTarget, result.filePath)}`);
      a11yMsgs.forEach((m) =>
        console.log(
          `   └─ ${m.severity === 1 ? "⚠️ Warning" : "❌ Violation"} at ${m.line}:${m.column} -> ${m.message}`
        )
      );
    }
  });

  console.log(
    `\n[a11ygraf] Completed. ${violations} violation(s) and ${warnings} warning(s) found.`
  );
  const graphSummary = pluginModule.getGraphSummary?.();
  const graphExported = pluginModule.exportGraph(graphOutputPath);
  if (graphExported) {
    console.log(
      `[a11ygraf] Graph data written to ${
        graphOutputPath ||
        path.resolve(
          __dirname,
          "../../visualizer-dashboard/public/graph-data.json"
        )
      }`
    );
  }
  if (graphSummary?.unverified > 0) {
    console.log(
      `[a11ygraf] ${graphSummary.unverified} component boundary/boundaries need additional runtime accessibility testing (not counted as violations). Use the dashboard's "Needs testing" view for details.`
    );
  }

  if (showUI) {
    console.log(`[a11ygraf] Launching Visualizer Dashboard at ${DASHBOARD_URL}...`);
    openBrowser(DASHBOARD_URL);
  }
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});