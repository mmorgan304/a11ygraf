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
    trace?: string[];
}
interface TraceContext {
    filePath: string;
    program: ESTree.Program;
    visited: Set<string>;
    steps: string[];
    nativeProp?: string;
    knownValue?: string | number | boolean;
    budget: {
        remaining: number;
    };
    depth: number;
}
/** Resolves a component binding at a JSX call site and checks its definition for forwarding. */
export declare function evaluateBoundaryPassthrough(context: Rule.RuleContext, node: Rule.Node, tagName: string, matchedProps: string[], evaluation: BarrierRule["evaluation"]): BoundaryEvaluationResult;
/** Loads an imported component and evaluates it using the same forwarding rules as local code. */
export declare function resolveAndEvaluateImportedComponent(currentFilePath: string, importSource: string, exportedName: string, matchedProps: string[], evaluation?: BarrierRule["evaluation"], knownValue?: string | number | boolean): BoundaryEvaluationResult;
export { clearImportedComponentCache };
/** Determines whether every inspected render path forwards the requested props. */
export declare function checkComponentPassthrough(defNode: ESTree.Node, matchedProps: string[], evaluation?: BarrierRule["evaluation"], traceContext?: TraceContext): Pick<BoundaryEvaluationResult, "status" | "reason">;
