/** Collects component-boundary results in memory and exports them for the graph visualizer. */
// eslint-rules/graph-exporter.ts
import * as fs from "fs";
import * as path from "path";
import { fileURLToPath } from "url";
const graphStore = {
    nodes: new Map(),
    edges: [],
};
/** Counts recorded component nodes by violation and unverified status. */
export function getGraphSummary() {
    const nodes = Array.from(graphStore.nodes.values());
    return {
        violations: nodes.filter((node) => node.status === "violation").length,
        unverified: nodes.filter((node) => node.status === "unverified").length,
    };
}
/** Writes the accumulated graph as JSON, returning false when export is disabled or empty. */
export function exportGraph(outputPath) {
    if (process.env.A11YGRAF_DISABLE_GRAPH_EXPORT === "1")
        return false;
    if (graphStore.nodes.size === 0)
        return false;
    const resolvedOutputPath = outputPath ||
        path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../visualizer-dashboard/public/graph-data.json");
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
    fs.mkdirSync(path.dirname(resolvedOutputPath), { recursive: true });
    fs.writeFileSync(resolvedOutputPath, JSON.stringify(payload, null, 2), "utf-8");
    return true;
}
/** Adds or replaces a graph node, keyed by its stable identifier. */
export function recordNode(node) {
    graphStore.nodes.set(node.id, node);
}
/** Appends a graph edge describing a prop-passing relationship. */
export function recordEdge(edge) {
    graphStore.edges.push(edge);
}
