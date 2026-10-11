import barrierRule from "./barrier-reader";
import rulesConfig from "./a11y-barrier-rules.json";

export const plugin = {
  meta: {
    name: "eslint-plugin-a11y-barrier",
    version: "1.0.0",
  },
  rules: {
    "aria-passthrough": barrierRule,
  },
  configs: {},
};

// Standard Flat Config Helper
export const configs = {
  recommended: {
    plugins: {
      "a11y-barrier": plugin,
    },
    rules: {
      "a11y-barrier/aria-passthrough": "error",
    },
  },
};

export default plugin;