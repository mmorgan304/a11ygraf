import type { Rule } from "eslint";
import type * as ESTree from "estree";
export interface BarrierRule {
    id: string;
    name: string;
    severity: "error" | "warning";
    match: {
        componentPattern: string;
        triggerAttributes: string[];
    };
    evaluation?: {
        boundaryCheck?: "restSpread" | "explicitBinding" | string;
    };
    description?: string;
    message: string;
}
export type BoundaryStatus = "forwarded" | "blocked" | "unverified";
export interface BoundaryEvaluationResult {
    status: BoundaryStatus;
    definitionFilePath: string;
    reason?: string;
}
declare const rule: Rule.RuleModule;
export declare function resolveAndEvaluateImportedComponent(currentFilePath: string, importSource: string, exportedName: string, matchedProps: string[]): BoundaryEvaluationResult;
export declare function checkComponentPassthrough(defNode: ESTree.Node, matchedProps: string[]): Pick<BoundaryEvaluationResult, "status" | "reason">;
export default rule;
