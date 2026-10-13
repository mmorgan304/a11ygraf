export interface GraphNode {
    id: string;
    label: string;
    type: "page" | "component" | "native-element";
    filePath: string;
    status: "pass" | "violation" | "neutral";
    failureReason?: string;
}
export interface GraphEdge {
    id: string;
    source: string;
    target: string;
    passedAttributes: string[];
    passthroughStatus: "forwarded" | "swallowed";
    line?: number;
    column?: number;
}
export declare function registerGraphExporter(): void;
export declare function recordNode(node: GraphNode): void;
export declare function recordEdge(edge: GraphEdge): void;
