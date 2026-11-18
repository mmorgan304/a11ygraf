import barrierRule, { clearImportedComponentCache, createBarrierRule, validateRulesConfig, } from "./barrier-reader.js";
import rulesConfig from "./a11y-barrier-rules.json" with { type: "json" };
import { exportGraph, getGraphSummary } from "./graph-exporter.js";
export const defaultRulesConfig = validateRulesConfig(rulesConfig);
export function createConfiguredPlugin(input) {
    const config = validateRulesConfig(input);
    const configuredRules = Object.fromEntries(config.rules.map((ruleSpec) => [
        ruleSpec.id,
        createBarrierRule([ruleSpec]),
    ]));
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
export { clearImportedComponentCache, exportGraph, getGraphSummary, validateRulesConfig, };
export default plugin;
