import { clearImportedComponentCache, validateRulesConfig } from "./barrier-reader.js";
import { exportGraph, getGraphSummary } from "./graph-exporter.js";
export declare const defaultRulesConfig: import("./barrier-rule-config.js").BarrierRulesConfig;
export declare function createConfiguredPlugin(input: unknown): {
    meta: {
        name: string;
        version: string;
    };
    rules: {
        "aria-passthrough": import("eslint").Rule.RuleModule;
    };
    configs: {};
};
export declare const rules: {
    "aria-passthrough": import("eslint").Rule.RuleModule;
};
export declare const plugin: {
    meta: {
        name: string;
        version: string;
    };
    rules: {
        "aria-passthrough": import("eslint").Rule.RuleModule;
    };
    configs: {};
};
export declare const configs: {
    recommended: {
        plugins: {
            a11ygraf: {
                meta: {
                    name: string;
                    version: string;
                };
                rules: {
                    "aria-passthrough": import("eslint").Rule.RuleModule;
                };
                configs: {};
            };
        };
        rules: {
            "a11ygraf/aria-passthrough": string;
        };
    };
};
export { clearImportedComponentCache, exportGraph, getGraphSummary, validateRulesConfig, };
export default plugin;
