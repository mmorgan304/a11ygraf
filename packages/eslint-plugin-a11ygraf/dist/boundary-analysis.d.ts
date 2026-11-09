import type { Rule } from "eslint";
import type * as ESTree from "estree";
import type { BarrierRule } from "./barrier-rule-config.js";
interface JSXAttributeNode extends ESTree.BaseNode {
    type: "JSXAttribute";
    name?: {
        type: "JSXIdentifier";
        name: string;
    };
    value?: ESTree.Node | null;
}
interface JSXSpreadAttributeNode extends ESTree.BaseNode {
    type: "JSXSpreadAttribute";
    argument: ESTree.Node;
}
type JSXAttributeOrSpread = JSXAttributeNode | JSXSpreadAttributeNode;
export interface JSXOpeningElementNode extends ESTree.BaseNode {
    type: "JSXOpeningElement";
    name?: {
        type: "JSXIdentifier" | string;
        name?: string;
    };
    attributes: JSXAttributeOrSpread[];
}
interface ScopeDef {
    type: string;
    node: ESTree.Node;
}
interface ScopeVariable {
    name: string;
    defs: ScopeDef[];
    identifiers?: ESTree.Node[];
}
interface ESLintScope {
    variables: ScopeVariable[];
    upper: ESLintScope | null;
}
export type BoundaryStatus = "forwarded" | "blocked" | "unverified";
export interface BoundaryEvaluationResult {
    status: BoundaryStatus;
    definitionFilePath: string;
    reason?: string;
}
export interface TriggeredProps {
    matchedProps: string[];
    hasUnknownSpread: boolean;
}
export declare function getCurrentScope(context: Rule.RuleContext, node: Rule.Node): ESLintScope | null;
export declare function getTriggeredProps(attributes: JSXAttributeOrSpread[], triggerAttributes: string[], scope: ESLintScope | null, excludeAttributes?: string[]): TriggeredProps;
export declare function evaluateBoundaryPassthrough(context: Rule.RuleContext, node: Rule.Node, tagName: string, matchedProps: string[], evaluation: BarrierRule["evaluation"]): BoundaryEvaluationResult;
export declare function resolveAndEvaluateImportedComponent(currentFilePath: string, importSource: string, exportedName: string, matchedProps: string[], evaluation?: BarrierRule["evaluation"]): BoundaryEvaluationResult;
export declare function checkComponentPassthrough(defNode: ESTree.Node, matchedProps: string[], evaluation?: BarrierRule["evaluation"]): Pick<BoundaryEvaluationResult, "status" | "reason">;
export {};
