/**
 * Public entry point for the a11ygraf ESLint plugin. It exposes the built-in
 * rules for legacy and flat ESLint configuration, a recommended flat-config
 * preset, and helpers for creating plugins from custom rules and exporting
 * analysis graph data.
 */
import barrierRule, {
  clearImportedComponentCache,
  createBarrierRule,
  validateRulesConfig,
} from "./barrier-reader.js";
import rulesConfig from "./a11y-barrier-rules.json" with { type: "json" };
import { exportGraph, getGraphSummary } from "./graph-exporter.js";
import { usageRule } from "./usage-reader.js";

/** Validated built-in rules shipped with the plugin. */
export const defaultRulesConfig = validateRulesConfig(rulesConfig);

/** Creates a plugin with one rule per configured rule ID and an aggregate legacy rule. */
export function createConfiguredPlugin(input: unknown) {
  const config = validateRulesConfig(input);
  const configuredRules = Object.fromEntries(
    config.rules.map((ruleSpec) => [
      ruleSpec.id,
      createBarrierRule([ruleSpec]),
    ])
  );
  const legacyRule = createBarrierRule(config.rules);
  return {
    meta: {
      name: "eslint-plugin-a11ygraf",
      version: "1.0.0",
    },
    rules: {
      "aria-passthrough": legacyRule,
      ...configuredRules,
    },
    configs: {},
  };
}

// Legacy eslintrc entry point: ESLint v8 reads rules from the named export.
export const rules = {
  "aria-passthrough": barrierRule,
};

/** Plugin object for ESLint's ESM and flat-config APIs. */
export const plugin = {
  meta: {
    name: "eslint-plugin-a11ygraf",
    version: "1.0.0",
  },
  rules,
  configs: {},
};

/** Flat-config preset that registers the plugin and enables its aggregate rule as an error. */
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

/** Public helpers for cache management, graph export, and rule-config validation. */
export {
  clearImportedComponentCache,
  exportGraph,
  getGraphSummary,
  usageRule,
  validateRulesConfig,
};

export default plugin;