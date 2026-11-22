export interface BarrierRule {
    id: string;
    name: string;
    severity: "error" | "warning";
    match: {
        componentPattern: string;
        triggerAttributes: string[];
        excludeAttributes?: string[];
    };
    evaluation?: {
        boundaryCheck?: "restSpreadOrForwardRef" | "explicitPropBinding" | "discernibleButtonName" | "imageAltPassthrough" | "linkNamePassthrough" | "controlLabelPassthrough" | "dialogNamePassthrough" | "iframeTitlePassthrough";
        requiredTargetProps?: string[];
        definitionCheck?: "restPropsPassthrough" | "restPropsReview";
        targetRequirements?: Record<string, {
            elements?: string[];
            roles?: string[];
        }>;
    };
    description?: string;
    message: string;
}
export interface BarrierRulesConfig {
    version?: string;
    rules: BarrierRule[];
}
export type TargetRequirements = NonNullable<BarrierRule["evaluation"]>["targetRequirements"];
export declare function loadWorkspaceRules(filename: string, fallbackRules: BarrierRule[]): BarrierRule[];
export declare function validateRulesConfig(input: unknown): BarrierRulesConfig;
