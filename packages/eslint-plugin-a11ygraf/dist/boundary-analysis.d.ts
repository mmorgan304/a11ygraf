/** Resolves component definitions and coordinates their boundary analyses. */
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
/** Resolves a component binding at a JSX call site and checks its definition for forwarding. */
export declare function evaluateBoundaryPassthrough(context: Rule.RuleContext, node: Rule.Node, tagName: string, matchedProps: string[], evaluation: BarrierRule["evaluation"]): BoundaryEvaluationResult;
/** Loads an imported component and evaluates it using the same forwarding rules as local code. */
export declare function resolveAndEvaluateImportedComponent(currentFilePath: string, importSource: string, exportedName: string, matchedProps: string[], evaluation?: BarrierRule["evaluation"]): BoundaryEvaluationResult;
export { clearImportedComponentCache };
/** Determines whether every inspected render path forwards the requested props. */
export declare function checkComponentPassthrough(defNode: ESTree.Node, matchedProps: string[], evaluation?: BarrierRule["evaluation"]): Pick<BoundaryEvaluationResult, "status" | "reason">;
