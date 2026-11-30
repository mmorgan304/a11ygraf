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

export interface GraphUsage {
  componentId: string;
  filePath: string;
  line: number;
  column: number;
}

const graphStore = {
  nodes: new Map<string, GraphNode>(),
  edges: [] as GraphEdge[],
  usages: new Map<string, GraphUsage>(),
};

function getPackageRoots(filePaths: string[]): string[] {
  const cached = new Map<string, string | undefined>();
  const roots = new Set<string>();
  for (const filePath of filePaths) {
    if (!path.isAbsolute(filePath)) continue;
    let directory = path.dirname(filePath);
    const visited: string[] = [];
    while (!cached.has(directory)) {
      visited.push(directory);
      if (fs.existsSync(path.join(directory, "package.json"))) {
        cached.set(directory, directory);
        break;
      }
      const parent = path.dirname(directory);
      if (parent === directory) {
        cached.set(directory, undefined);
        break;
      }
      directory = parent;
    }
    const root = cached.get(directory);
    for (const item of visited) cached.set(item, root);
    if (root) roots.add(root);
  }
  return [...roots];
}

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
  const nodes = Array.from(graphStore.nodes.values());
  const usages = Array.from(graphStore.usages.values());
  const payload = {
    version: "1.0",
    generatedAt: new Date().toISOString(),
    summary: {
      totalNodes: graphStore.nodes.size,
      totalEdges: graphStore.edges.length,
    },
    nodes,
    edges: graphStore.edges,
    usages,
    packageRoots: getPackageRoots([
      ...nodes.map((node) => node.filePath),
      ...usages.map((usage) => usage.filePath),
    ]),
  };

  fs.mkdirSync(path.dirname(resolvedOutputPath), { recursive: true });
  fs.writeFileSync(
    resolvedOutputPath,
    JSON.stringify(payload, null, 2),
    "utf-8"
  );
  return true;
}

/** Records a node while retaining any higher-priority finding already recorded for it. */
export function recordNode(node: GraphNode): void {
  const previous = graphStore.nodes.get(node.id);
  const priority = { neutral: 0, pass: 1, unverified: 2, violation: 3 };
  if (previous && priority[previous.status] > priority[node.status]) return;
  graphStore.nodes.set(node.id, node);
}

/** Appends a graph edge describing a prop-passing relationship. */
export function recordEdge(edge: GraphEdge): void {
  graphStore.edges.push(edge);
}

/** Records a resolved JSX usage independently of whether it triggered a rule. */
export function recordUsage(usage: GraphUsage): void {
  graphStore.usages.set(JSON.stringify(usage), usage);
}