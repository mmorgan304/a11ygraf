/** Checks whether accessible-name props reach the appropriate native target inside a component. */
import type * as ESTree from "estree";
export type NameBoundaryCheck = "discernibleButtonName" | "imageAltPassthrough" | "linkNamePassthrough" | "controlLabelPassthrough" | "dialogNamePassthrough" | "iframeTitlePassthrough";
export declare function isNameBoundaryCheck(boundaryCheck: string | undefined): boundaryCheck is NameBoundaryCheck;
type NameBoundaryResult = {
    status: "forwarded" | "blocked" | "unverified";
    reason?: string;
};
/** Checks whether a custom component forwards a supplied name to its native target. */
export declare function checkAccessibleNameWrapper(fnNode: ESTree.Function, matchedProps: string[], boundaryCheck: NameBoundaryCheck): NameBoundaryResult;
export {};
