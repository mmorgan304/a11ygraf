/**
 * Collects the component-boundary findings produced during a scan in an
 * in-memory graph. Nodes represent callers, components, and native elements;
 * edges capture prop-passing relationships, statuses, source locations, and
 * available traces. The module summarizes and exports this data as JSON for the
 * visualizer, using its default data path unless a custom path is supplied.
 */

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
  trace?: string[];
}

const graphStore = {
  nodes: new Map<string, GraphNode>(),
  edges: [] as GraphEdge[],
};

/** Counts recorded component nodes by violation and unverified status. */
export function getGraphSummary(): { violations: number; unverified: number } {
  const nodes = Array.from(graphStore.nodes.values());
  return {
    violations: nodes.filter((node) => node.status === "violation").length,
    unverified: nodes.filter((node) => node.status === "unverified").length,
  };
}

/** Writes the accumulated graph as JSON, returning false when export is disabled or empty. */
export function exportGraph(outputPath?: string): boolean {
  if (process.env.A11YGRAF_DISABLE_GRAPH_EXPORT === "1") return false;
  if (graphStore.nodes.size === 0) return false;

  const resolvedOutputPath =
    outputPath ||
    path.resolve(
      path.dirname(fileURLToPath(import.meta.url)),
      "../../visualizer-dashboard/public/graph-data.json"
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

  fs.mkdirSync(path.dirname(resolvedOutputPath), { recursive: true });
  fs.writeFileSync(
    resolvedOutputPath,
    JSON.stringify(payload, null, 2),
    "utf-8"
  );
  return true;
}

/** Adds or replaces a graph node, keyed by its stable identifier. */
export function recordNode(node: GraphNode): void {
  graphStore.nodes.set(node.id, node);
}

/** Appends a graph edge describing a prop-passing relationship. */
export function recordEdge(edge: GraphEdge): void {
  graphStore.edges.push(edge);
}