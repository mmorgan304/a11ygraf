import type { Rule } from "eslint";
import { type BarrierRule } from "./barrier-rule-config.js";
export declare function createBarrierRule(ruleSpecs: BarrierRule[]): Rule.RuleModule;
declare const rule: Rule.RuleModule;
export { validateRulesConfig } from "./barrier-rule-config.js";
export type { BarrierRule, BarrierRulesConfig } from "./barrier-rule-config.js";
export { checkComponentPassthrough, getTriggeredProps, resolveAndEvaluateImportedComponent, } from "./boundary-analysis.js";
export type { JSXOpeningElementNode } from "./boundary-analysis.js";
export default rule;
