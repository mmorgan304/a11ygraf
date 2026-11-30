/**
 * Converts scan data into React Flow nodes and edges for each dashboard view.
 * The positioning algorithms live separately so filtering, presentation, and
 * edge aggregation can be understood independently of the layout calculations.
 */
import { MarkerType } from "@xyflow/react";
import type { Edge, Node } from "@xyflow/react";
import { displayPathsInText } from "./pathDisplay.js";
import { calculateForceLayout, calculateViolationLayout, calculateClusterLayout } from "./layoutAlgorithms.js";
import type { Position, LayoutEdge, FileCluster, ViolationLayoutNode } from "./layoutAlgorithms.js";
import { getNodeLabel } from "./graphLabels.js";

export interface GraphNodeData {
  id: string;
  label: string;
  type: string;
  filePath?: string;
  status: "neutral" | "pass" | "violation" | "unverified";
  failureReason?: string;
}

export interface GraphEdgeData {
  id: string;
  source: string;
  target: string;
  passedAttributes?: string[];
  passthroughStatus?: "forwarded" | "swallowed" | "unverified";
  relation?: "containment";
  line?: number;
  column?: number;
  trace?: string[];
}

export interface GraphData {
  nodes?: GraphNodeData[];
  edges?: GraphEdgeData[];
  usages?: GraphUsageData[];
  packageRoots?: string[];
  generatedAt?: string;
}

export interface GraphUsageData {
  componentId: string;
  filePath: string;
  line: number;
  column: number;
}

interface PositionedNode extends Node {
  data: Node["data"] & { clusterKey?: string };
}

export interface GraphViewOptions {
  mode: "all" | "violations" | "unverified";
  showIsolatedFiles: boolean;
  expandedFiles: Set<string>;
  clusterOffsets: Map<string, Position>;
}

export interface GraphView {
  nodes: Node[];
  edges: Edge[];
  totalViolations: number;
  totalUnverified: number;
  hiddenIsolatedNodes: number;
}

/** Gets the source file, including the ID fallback used by older graph data. */
function getNodeFilePath(node: GraphNodeData): string {
  return node.filePath || node.id.split("::")[0] || node.id;
}

/** Selects the CSS class for a graph finding or a visual file anchor. */
function getNodeClassName(
  status: GraphNodeData["status"],
  isFileNode = false
): string {
  return `graph-node graph-node--${isFileNode ? "file" : status}`;
}

/** Converts a recorded or containment edge into a styled React Flow edge. */
function toFlowEdge(
  edge: GraphEdgeData & { count?: number },
  isContainment = false
): Edge {
  const isSwallowed = edge.passthroughStatus === "swallowed";
  const isUnverified = edge.passthroughStatus === "unverified";
  const edgeType = isContainment
    ? "containment"
    : isSwallowed
    ? "swallowed"
    : isUnverified
    ? "unverified"
    : "forwarded";
  return {
    id: edge.id,
    source: edge.source,
    target: edge.target,
    animated: !isContainment && isSwallowed,
    label: edge.count
      ? `${edge.count} connections`
      : edge.passedAttributes?.length
      ? `[${edge.passedAttributes.join(", ")}]`
      : "",
    className: `graph-edge graph-edge--${edgeType}`,
    markerEnd: isContainment
      ? undefined
      : {
          type: MarkerType.ArrowClosed,
          color: `var(--graph-edge-${edgeType})`,
        },
  };
}

/** Builds the focused graph with optional source-file anchors above its nodes. */
function getViolationView(
  rawNodes: GraphNodeData[],
  rawEdges: GraphEdgeData[],
  totalViolations: number,
  totalUnverified: number,
  hiddenIsolatedNodes: number,
  includeFileAnchors = true
): GraphView {
  const fileGroups = new Map<string, GraphNodeData[]>();
  rawNodes.forEach((node) => {
    const filePath = getNodeFilePath(node);
    const group = fileGroups.get(filePath) || [];
    group.push(node);
    fileGroups.set(filePath, group);
  });

  const fileNodes: FileCluster[] = includeFileAnchors
    ? [...fileGroups.entries()].map(([filePath, members]) => ({
        id: `file:${filePath}`,
        label: filePath.split(/[\\/]/).pop() || filePath,
        filePath,
        type: "file",
        status: "neutral",
        members,
      }))
    : [];
  const fileNodeByPath = new Map(
    fileNodes.map((node) => [node.filePath, node])
  );
  const layoutNodes: ViolationLayoutNode[] = [...fileNodes, ...rawNodes];
  // File anchors connect the visual group to its members, not caller to callee.
  const containmentLayoutEdges = rawNodes.map((node) => ({
    source: fileNodeByPath.get(getNodeFilePath(node))?.id || "",
    target: node.id,
  }));
  const positions = includeFileAnchors
    ? calculateViolationLayout(layoutNodes, [...rawEdges, ...containmentLayoutEdges])
    : calculateForceLayout(layoutNodes, rawEdges, 280, 260);

  const nodes: Node[] = layoutNodes.map((node) => {
    const isFileNode = "members" in node;
    const status = node.status;
    return {
      id: node.id,
      type: "default",
      position: positions.get(node.id) || { x: 0, y: 0 },
      data: {
        label: isFileNode
          ? `${node.label}\nSource file · ${node.members.length} related nodes`
          : getNodeLabel(node),
      },
      className: getNodeClassName(status, isFileNode),
    };
  });
  const edges: Edge[] = [
    ...rawEdges.map((edge) => toFlowEdge(edge)),
    ...containmentLayoutEdges.map((edge, index) =>
      toFlowEdge(
        {
          id: `e-${edge.source}-${edge.target}-contains`,
          ...edge,
        },
        true
      )
    ),
  ];

  return {
    nodes,
    edges,
    totalViolations,
    totalUnverified,
    hiddenIsolatedNodes,
  };
}

/** Builds the All Nodes view, collapsing or expanding each source-file group. */
function getClusterView(
  rawNodes: GraphNodeData[],
  rawEdges: GraphEdgeData[],
  options: GraphViewOptions,
  totalViolations: number,
  totalUnverified: number,
  hiddenIsolatedNodes: number
): GraphView {
  const fileGroups = new Map<string, GraphNodeData[]>();
  const fileForNodeId = new Map<string, string>();
  rawNodes.forEach((node) => {
    const filePath = getNodeFilePath(node);
    const group = fileGroups.get(filePath) || [];
    group.push(node);
    fileGroups.set(filePath, group);
    fileForNodeId.set(node.id, filePath);
  });

  const clusters: FileCluster[] = [...fileGroups.entries()].map(
    ([filePath, members]) => ({
      id: `cluster:${filePath}`,
      label: filePath.split(/[\\/]/).pop() || filePath,
      filePath,
      type: "file",
      status: "neutral",
      members,
    })
  );
  const clusterIdForFile = (filePath: string) => `cluster:${filePath}`;
  // Arrange files by cross-file dependencies; same-file edges need no cluster link.
  const clusterEdges: LayoutEdge[] = rawEdges.flatMap((edge) => {
    const sourceFile = fileForNodeId.get(edge.source);
    const targetFile = fileForNodeId.get(edge.target);
    if (!sourceFile || !targetFile || sourceFile === targetFile) return [];
    return [{
      source: clusterIdForFile(sourceFile),
      target: clusterIdForFile(targetFile),
    }];
  });
  const { positions: clusterPositions, sizes: clusterSizes } = calculateClusterLayout(
    clusters, clusterEdges, options.expandedFiles
  );
  const visibleNodes: PositionedNode[] = [];
  // Map original endpoints to either their expanded node or collapsed file.
  const renderedIdForNode = new Map<string, string>();
  const containmentEdges: GraphEdgeData[] = [];

  clusters.forEach((cluster) => {
    const baseCenter = clusterPositions.get(cluster.id) || { x: 0, y: 0 };
    const offset = options.clusterOffsets.get(cluster.filePath) || { x: 0, y: 0 };
    const size = clusterSizes.get(cluster.id)!;
    const origin = { x: baseCenter.x + offset.x, y: baseCenter.y + offset.y };
    const center = { x: origin.x + (size.width - 230) / 2, y: origin.y };
    const expanded = options.expandedFiles.has(cluster.filePath);
    const violations = cluster.members.filter(
      (member) => member.status === "violation"
    ).length;
    const needsTesting = cluster.members.filter(
      (member) => member.status === "unverified"
    ).length;
    const statusClasses = `${violations ? " graph-cluster--violation" : ""}${needsTesting ? " graph-cluster--unverified" : ""}`;
    const summary = `${cluster.members.length} nodes · ${violations} violations\n${needsTesting} need testing`;

    if (!expanded) {
      visibleNodes.push({
        id: cluster.id,
        type: "default",
        position: center,
        data: {
          clusterKey: cluster.filePath,
          label: `${cluster.label}\n${summary}\nClick to expand`,
        },
        className: `graph-cluster${statusClasses}`,
      });
      cluster.members.forEach((member) =>
        renderedIdForNode.set(member.id, cluster.id)
      );
      return;
    }

    visibleNodes.push({
      id: cluster.id,
      type: "default",
      position: center,
      data: {
        clusterKey: cluster.filePath,
        label: `${cluster.label}\n${summary}\nClick to collapse`,
      },
      className: `graph-cluster graph-cluster--expanded${statusClasses}`,
    });

    cluster.members.forEach((member, index) => {
      const position = {
        x: origin.x + size.memberPositions[index].x,
        y: origin.y + size.memberPositions[index].y,
      };
      renderedIdForNode.set(member.id, member.id);
      visibleNodes.push({
        id: member.id,
        type: "default",
        position,
        data: {
          label: getNodeLabel(member),
        },
        className: getNodeClassName(member.status),
      });
      containmentEdges.push({
        id: `e-${cluster.id}-${member.id}-contains`,
        source: cluster.id,
        target: member.id,
        relation: "containment",
      });
    });
  });

  const collapsedEdges = new Map<
    string,
    GraphEdgeData & { count: number }
  >();
  const renderedEdges: (GraphEdgeData & { count?: number })[] = [];
  rawEdges.forEach((edge) => {
    const source = renderedIdForNode.get(edge.source);
    const target = renderedIdForNode.get(edge.target);
    if (!source || !target || source === target) return;

    const sourceFile = fileForNodeId.get(edge.source);
    const targetFile = fileForNodeId.get(edge.target);
    const sourceCollapsed = !options.expandedFiles.has(sourceFile || "");
    const targetCollapsed = !options.expandedFiles.has(targetFile || "");
    // A collapsed connection represents all its call sites; retain the worst status.
    if (sourceCollapsed && targetCollapsed) {
      const key = `${source}->${target}`;
      const existing = collapsedEdges.get(key);
      if (existing) {
        existing.count += 1;
        if (
          edge.passthroughStatus === "swallowed" ||
          (edge.passthroughStatus === "unverified" &&
            existing.passthroughStatus !== "swallowed")
        ) {
          existing.passthroughStatus = edge.passthroughStatus;
        }
      } else {
        collapsedEdges.set(key, {
          ...edge,
          id: `cluster-edge-${key}`,
          source,
          target,
          count: 1,
        });
      }
      return;
    }
    renderedEdges.push({ ...edge, source, target });
  });

  const edges: Edge[] = [
    ...[...renderedEdges, ...collapsedEdges.values()].map((edge) =>
      toFlowEdge(edge)
    ),
    ...containmentEdges.map((edge) => toFlowEdge(edge, true)),
  ];
  return {
    nodes: visibleNodes,
    edges,
    totalViolations,
    totalUnverified,
    hiddenIsolatedNodes,
  };
}

/** Filters scan data for the requested view and returns its rendered graph and totals. */
export function createGraphView(
  graphData: GraphData,
  options: GraphViewOptions
): GraphView {
  // Shorten explanations on copies so graph data and exports retain full paths.
  let rawNodes = (graphData.nodes || []).map((node) =>
    node.failureReason
      ? { ...node, failureReason: displayPathsInText(node.failureReason, graphData.packageRoots) }
      : node
  );
  let rawEdges = graphData.edges || [];
  let totalViolations = 0;
  let totalUnverified = 0;
  for (const node of rawNodes) {
    if (node.status === "violation") totalViolations++;
    if (node.status === "unverified") totalUnverified++;
  }
  let hiddenIsolatedNodes = 0;

  if (!options.showIsolatedFiles && options.mode === "all") {
    const connectedNodeIds = new Set<string>();
    rawEdges.forEach((edge) => {
      connectedNodeIds.add(edge.source);
      connectedNodeIds.add(edge.target);
    });
    const relevantNodes = rawNodes.filter(
      (node) =>
        connectedNodeIds.has(node.id) ||
        node.status === "violation" ||
        node.status === "unverified"
    );
    hiddenIsolatedNodes = rawNodes.length - relevantNodes.length;
    rawNodes = relevantNodes;
  }

  if (options.mode !== "all") {
    const focusedStatus =
      options.mode === "violations" ? "violation" : "unverified";
    const focusedIds = new Set(
      rawNodes
        .filter((node) => node.status === focusedStatus)
        .map((node) => node.id)
    );
    if (options.mode === "unverified") {
      rawNodes = rawNodes.filter((node) => focusedIds.has(node.id));
      // The unverified graph only retains edges between unverified nodes.
      // Keep edges touching a violation and include their other endpoints for context.
      rawEdges = rawEdges.filter(
        (edge) => focusedIds.has(edge.source) && focusedIds.has(edge.target)
      );
      return getViolationView(
        rawNodes,
        rawEdges,
        totalViolations,
        totalUnverified,
        hiddenIsolatedNodes,
        false
      );
    }

    rawEdges = rawEdges.filter(
      (edge) => focusedIds.has(edge.source) || focusedIds.has(edge.target)
    );
    const connectedNodeIds = new Set(focusedIds);
    rawEdges.forEach((edge) => {
      connectedNodeIds.add(edge.source);
      connectedNodeIds.add(edge.target);
    });
    rawNodes = rawNodes.filter((node) => connectedNodeIds.has(node.id));
    return getViolationView(
      rawNodes,
      rawEdges,
      totalViolations,
      totalUnverified,
      hiddenIsolatedNodes
    );
  }

  return getClusterView(
    rawNodes,
    rawEdges,
    options,
    totalViolations,
    totalUnverified,
    hiddenIsolatedNodes
  );
}
