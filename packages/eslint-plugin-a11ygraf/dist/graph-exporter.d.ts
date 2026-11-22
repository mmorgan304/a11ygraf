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
    trace?: string[];
}
/** Counts recorded component nodes by violation and unverified status. */
export declare function getGraphSummary(): {
    violations: number;
    unverified: number;
};
/** Writes the accumulated graph as JSON, returning false when export is disabled or empty. */
export declare function exportGraph(outputPath?: string): boolean;
/** Adds or replaces a graph node, keyed by its stable identifier. */
export declare function recordNode(node: GraphNode): void;
/** Appends a graph edge describing a prop-passing relationship. */
export declare function recordEdge(edge: GraphEdge): void;
