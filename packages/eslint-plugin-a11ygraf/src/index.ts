import barrierRule from "./barrier-reader.js";
import rulesConfig from "./a11y-barrier-rules.json" with { type: "json" };
import { getGraphSummary } from "./graph-exporter.js";

// 1. Top-level named export required for ESLint v8 (.eslintrc.json)
export const rules = {
  "aria-passthrough": barrierRule,
};

// 2. Plugin object for ESM / Flat Config
export const plugin = {
  meta: {
    name: "eslint-plugin-a11ygraf",
    version: "1.0.0",
  },
  rules,
  configs: {},
};

// 3. Standard Flat Config Helper
export const configs = {
  recommended: {
    plugins: {
      a11ygraf: plugin,
    },
    rules: {
      "a11ygraf/aria-passthrough": "error",
    },
  },
};

export { getGraphSummary };

export default plugin;