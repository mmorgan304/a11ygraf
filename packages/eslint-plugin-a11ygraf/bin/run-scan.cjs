#!/usr/bin/env node

const { ESLint } = require("eslint");
const tsParser = require("@typescript-eslint/parser");
const path = require("path");
const fs = require("fs");
const { exec } = require("child_process");

const rawArgs = process.argv.slice(2);
const showUI = rawArgs.includes("--ui");
const targetDir = rawArgs.find((arg) => !arg.startsWith("--")) || ".";

const DASHBOARD_URL = "http://localhost:5173";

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

async function run() {
  const absoluteTarget = path.resolve(targetDir);
  process.chdir(absoluteTarget);

  const pluginPath = path.resolve(__dirname, "../dist/index.js");
  const plugin = require(pluginPath);

  const customRulesPath = path.join(absoluteTarget, "a11y-barrier-rules.json");
  const barrierRules = fs.existsSync(customRulesPath)
    ? JSON.parse(fs.readFileSync(customRulesPath, "utf-8"))
    : {
        rules: [
          {
            id: "aria-passthrough",
            name: "ARIA Attribute Passthrough",
            match: { componentPattern: "^[A-Z]", triggerAttributes: ["aria-*", "id", "role"] }
          }
        ]
      };

  const eslint = new ESLint({
    cwd: absoluteTarget,
    overrideConfigFile: true,
    overrideConfig: [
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
        plugins: { a11ygraf: plugin },
        rules: { "a11ygraf/aria-passthrough": "error" },
      },
    ],
  });

  console.log(`[a11ygraf] Scanning: ${absoluteTarget}`);
  const results = await eslint.lintFiles(["**/*.tsx", "**/*.ts"]);

  let violations = 0;
  results.forEach((result) => {
    const a11yMsgs = result.messages.filter((m) => m.ruleId && m.ruleId.startsWith("a11ygraf/"));
    if (a11yMsgs.length > 0) {
      violations += a11yMsgs.length;
      console.log(`\n❌ Violation in: ${path.relative(absoluteTarget, result.filePath)}`);
      a11yMsgs.forEach((m) => console.log(`   └─ Line ${m.line}:${m.column} -> ${m.message}`));
    }
  });

  console.log(`\n[a11ygraf] Completed. ${violations} violation(s) found.`);
  const graphSummary = plugin.getGraphSummary?.();
  if (graphSummary?.unverified > 0) {
    console.log(
      `[a11ygraf] ${graphSummary.unverified} component boundary/boundaries could not be verified (not included in violations).`
    );
  }

  if (showUI) {
    console.log(`[a11ygraf] Launching Visualizer Dashboard at ${DASHBOARD_URL}...`);
    openBrowser(DASHBOARD_URL);
  }
}

run().catch(console.error);