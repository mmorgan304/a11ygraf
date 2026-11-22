/** Checks whether component props flow through JSX expressions to suitable targets. */
import type * as ESTree from "estree";
import type { BarrierRule, TargetRequirements } from "./barrier-rule-config.js";
import { type ComponentPropBindings } from "./component-analysis-utils.js";
export type ForwardingCheck = "forwarded" | "blocked" | "unverified";
/** Checks a JSX return expression against the component's prop bindings and target requirements. */
export declare function forwardsPropsInExpression(expression: ESTree.Node, props: string[], bindings: ComponentPropBindings, boundaryCheck: NonNullable<BarrierRule["evaluation"]>["boundaryCheck"], targetRequirements: TargetRequirements): ForwardingCheck;
/** Finds component return statements while excluding returns inside nested functions. */
