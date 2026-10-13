import type { Rule } from "eslint";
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
        allowImportedBoundaries?: boolean;
    };
    description?: string;
    message: string;
}
declare const rule: Rule.RuleModule;
export default rule;
