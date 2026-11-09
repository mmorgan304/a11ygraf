// eslint-rules/graph-exporter.ts
import * as fs from "fs";
import * as path from "path";
import { fileURLToPath } from "url";
const graphStore = {
    nodes: new Map(),
    edges: [],
};
export function getGraphSummary() {
    const nodes = Array.from(graphStore.nodes.values());
    return {
        violations: nodes.filter((node) => node.status === "violation").length,
        unverified: nodes.filter((node) => node.status === "unverified").length,
    };
}
let isExitHookRegistered = false;
export function registerGraphExporter() {
    if (isExitHookRegistered)
        return;
    isExitHookRegistered = true;
    process.on("beforeExit", () => {
        if (process.env.A11YGRAF_DISABLE_GRAPH_EXPORT === "1")
            return;
        if (graphStore.nodes.size === 0)
            return;
        const outputPath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../visualizer-dashboard/public/graph-data.json");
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
