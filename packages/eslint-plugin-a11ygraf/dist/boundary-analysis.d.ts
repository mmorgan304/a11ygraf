import type { Rule } from "eslint";
import type * as ESTree from "estree";
import type { BarrierRule } from "./barrier-rule-config.js";
import { clearImportedComponentCache } from "./imported-component.js";
export type BoundaryStatus = "forwarded" | "blocked" | "unverified";
export interface BoundaryEvaluationResult {
    status: BoundaryStatus;
    definitionFilePath: string;
    reason?: string;
}
export declare function evaluateBoundaryPassthrough(context: Rule.RuleContext, node: Rule.Node, tagName: string, matchedProps: string[], evaluation: BarrierRule["evaluation"]): BoundaryEvaluationResult;
export declare function resolveAndEvaluateImportedComponent(currentFilePath: string, importSource: string, exportedName: string, matchedProps: string[], evaluation?: BarrierRule["evaluation"]): BoundaryEvaluationResult;
export { clearImportedComponentCache };
export declare function checkComponentPassthrough(defNode: ESTree.Node, matchedProps: string[], evaluation?: BarrierRule["evaluation"]): Pick<BoundaryEvaluationResult, "status" | "reason">;
