// eslint-rules/graph-exporter.ts
import * as fs from "fs";
import * as path from "path";
import { fileURLToPath } from "url";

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

const graphStore = {
  nodes: new Map<string, GraphNode>(),
  edges: [] as GraphEdge[],
};

export function getGraphSummary(): { violations: number; unverified: number } {
  const nodes = Array.from(graphStore.nodes.values());
  return {
    violations: nodes.filter((node) => node.status === "violation").length,
    unverified: nodes.filter((node) => node.status === "unverified").length,
  };
}

let isExitHookRegistered = false;

export function registerGraphExporter(): void {
  if (isExitHookRegistered) return;
  isExitHookRegistered = true;

  process.on("beforeExit", () => {
    if (process.env.A11YGRAF_DISABLE_GRAPH_EXPORT === "1") return;
    if (graphStore.nodes.size === 0) return;

    const outputPath = path.resolve(
      path.dirname(fileURLToPath(import.meta.url)),
      "../../visualizer-dashboard/public/graph-data.json",
    );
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

export function recordNode(node: GraphNode): void {
  graphStore.nodes.set(node.id, node);
}

export function recordEdge(edge: GraphEdge): void {
  graphStore.edges.push(edge);
}