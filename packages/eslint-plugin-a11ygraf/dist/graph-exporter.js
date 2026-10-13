// eslint-rules/graph-exporter.ts
import * as fs from "fs";
import * as path from "path";
const graphStore = {
    nodes: new Map(),
    edges: [],
};
let isExitHookRegistered = false;
export function registerGraphExporter() {
    if (isExitHookRegistered)
        return;
    isExitHookRegistered = true;
    process.on("beforeExit", () => {
        if (graphStore.nodes.size === 0)
            return;
        const outputPath = path.resolve(process.cwd(), "graph-data.json");
        const payload = {
            version: "1.0",
            generatedAt: new Date().toISOString(),
            summary: {
                totalNodes: graphStore.nodes.size,
                totalEdges: graphStore.edges.length,
            },
            nodes: Array.from(graphStore.nodes.values()),
            edges: graphStore.edges,
        };
        fs.writeFileSync(outputPath, JSON.stringify(payload, null, 2), "utf-8");
    });
}
export function recordNode(node) {
    graphStore.nodes.set(node.id, node);
}
export function recordEdge(edge) {
    graphStore.edges.push(edge);
}
