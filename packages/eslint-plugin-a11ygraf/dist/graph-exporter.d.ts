export interface GraphNode {
    id: string;
    label: string;
    type: "page" | "component" | "native-element";
    filePath: string;
    status: "pass" | "violation" | "neutral" | "unverified";
    failureReason?: string;
}
export interface GraphEdge {
    id: string;
    source: string;
    target: string;
    passedAttributes: string[];
    passthroughStatus: "forwarded" | "swallowed" | "unverified";
    line?: number;
    column?: number;
}
export declare function getGraphSummary(): {
    violations: number;
    unverified: number;
};
export declare function exportGraph(outputPath?: string): boolean;
export declare function recordNode(node: GraphNode): void;
export declare function recordEdge(edge: GraphEdge): void;
