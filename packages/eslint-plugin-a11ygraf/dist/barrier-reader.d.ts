/** Implements the ESLint visitors that audit accessibility prop boundaries and report failures. */
import type { Rule } from "eslint";
import { type BarrierRule } from "./barrier-rule-config.js";
/** Creates an ESLint rule that audits component prop boundaries and records graph results. */
export declare function createBarrierRule(ruleSpecs: BarrierRule[] | ((filename: string) => BarrierRule[])): Rule.RuleModule;
declare const rule: Rule.RuleModule;
export { validateRulesConfig } from "./barrier-rule-config.js";
export type { BarrierRule, BarrierRulesConfig } from "./barrier-rule-config.js";
export { clearImportedComponentCache, checkComponentPassthrough, resolveAndEvaluateImportedComponent, } from "./boundary-analysis.js";
export { getTriggeredProps } from "./jsx-props.js";
export type { JSXOpeningElementNode } from "./jsx-props.js";
export default rule;
