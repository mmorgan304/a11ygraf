import { MarkerType } from "@xyflow/react";
import type { Edge, Node } from "@xyflow/react";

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
}

export interface GraphData {
  nodes?: GraphNodeData[];
  edges?: GraphEdgeData[];
  generatedAt?: string;
}

interface Position {
  x: number;
  y: number;
}

interface LayoutNode {
  id: string;
}

type ViolationLayoutNode = GraphNodeData | FileCluster;

interface LayoutEdge {
  source: string;
  target: string;
}

interface FileCluster extends LayoutNode {
  label: string;
  filePath: string;
  type: "file";
  status: "neutral";
  members: GraphNodeData[];
}

interface PositionedNode extends Node {
  data: Node["data"] & { clusterKey?: string };
}

const forceLayoutCache = new Map<string, Map<string, Position>>();
const maxForceLayoutCacheEntries = 12;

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

function calculateForceLayout(
  nodes: LayoutNode[],
  edges: LayoutEdge[],
  linkDistance = 500,
  collisionDistance = 400,
  initialPositions?: Map<string, Position>
): Map<string, Position> {
  const cacheKey = JSON.stringify([
    linkDistance,
    collisionDistance,
    nodes.map((node) => node.id),
    edges.map((edge) => [edge.source, edge.target]),
    initialPositions
      ? [...initialPositions.entries()].map(([id, position]) => [
          id,
          position.x,
          position.y,
        ])
      : null,
  ]);
  const cachedPositions = forceLayoutCache.get(cacheKey);
  if (cachedPositions) {
    forceLayoutCache.delete(cacheKey);
    forceLayoutCache.set(cacheKey, cachedPositions);
    return cachedPositions;
  }

  const positions = nodes.map((node, index) => {
    const angle = index * Math.PI * (3 - Math.sqrt(5));
    const radius = 20 * Math.sqrt(index + 1);
    return initialPositions?.get(node.id) || {
      x: Math.cos(angle) * radius,
      y: Math.sin(angle) * radius,
    };
  });
  const nodeIndexes = new Map(nodes.map((node, index) => [node.id, index]));
  const links = edges.flatMap((edge) => {
    const source = nodeIndexes.get(edge.source);
    const target = nodeIndexes.get(edge.target);
    return source === undefined || target === undefined ? [] : [{ source, target }];
  });

  for (let iteration = 0; iteration < 120; iteration++) {
    const forces = positions.map((position) => ({
      x: -position.x * 0.01,
      y: -position.y * 0.01,
    }));
    const buckets = new Map<string, number[]>();
    positions.forEach((position, index) => {
      const cellX = Math.floor(position.x / collisionDistance);
      const cellY = Math.floor(position.y / collisionDistance);
      const key = `${cellX},${cellY}`;
      const bucket = buckets.get(key) || [];
      bucket.push(index);
      buckets.set(key, bucket);
    });

    positions.forEach((position, first) => {
      const cellX = Math.floor(position.x / collisionDistance);
      const cellY = Math.floor(position.y / collisionDistance);
      for (let offsetX = -1; offsetX <= 1; offsetX++) {
        for (let offsetY = -1; offsetY <= 1; offsetY++) {
          const neighbors =
            buckets.get(`${cellX + offsetX},${cellY + offsetY}`) || [];
          neighbors.forEach((second) => {
            if (second <= first) return;
            const dx = position.x - positions[second].x;
            const dy = position.y - positions[second].y;
            const distanceSquared = Math.max(dx * dx + dy * dy, 1);
            const distance = Math.sqrt(distanceSquared);
            const collisionForce =
              distance < collisionDistance
                ? (collisionDistance - distance) * 0.05
                : 0;
            const force = 2500 / distanceSquared + collisionForce / distance;
            const forceX = dx * force;
            const forceY = dy * force;
            forces[first].x += forceX;
            forces[first].y += forceY;
            forces[second].x -= forceX;
            forces[second].y -= forceY;
          });
        }
      }
    });

    links.forEach(({ source, target }) => {
      const dx = positions[target].x - positions[source].x;
      const dy = positions[target].y - positions[source].y;
      const distance = Math.max(Math.sqrt(dx * dx + dy * dy), 1);
      const force = ((distance - linkDistance) / distance) * 0.012;
      const forceX = dx * force;
      const forceY = dy * force;
      forces[source].x += forceX;
      forces[source].y += forceY;
      forces[target].x -= forceX;
      forces[target].y -= forceY;
    });

    const temperature = 18 * (1 - iteration / 120) + 0.4;
    positions.forEach((position, index) => {
      const force = forces[index];
      const magnitude = Math.sqrt(force.x * force.x + force.y * force.y);
      const scale = magnitude > temperature ? temperature / magnitude : 1;
      position.x += force.x * scale;
      position.y += force.y * scale;
    });
  }

  const result = new Map(
    nodes.map((node, index) => [node.id, positions[index]])
  );
  forceLayoutCache.set(cacheKey, result);
  while (forceLayoutCache.size > maxForceLayoutCacheEntries) {
    const oldestKey = forceLayoutCache.keys().next().value;
    if (oldestKey === undefined) break;
    forceLayoutCache.delete(oldestKey);
  }
  return result;
}

function getNodeFilePath(node: GraphNodeData): string {
  return node.filePath || node.id.split("::")[0] || node.id;
}

function getNodeStyle(
  status: GraphNodeData["status"],
  isFileNode = false
): Node["style"] {
  return {
    background: isFileNode
      ? "#e0f2fe"
      : status === "violation"
      ? "#fef2f2"
      : status === "pass"
      ? "#f0fdf4"
      : status === "unverified"
      ? "#fffbeb"
      : "#f8fafc",
    border: `2px solid ${
      isFileNode
        ? "#0284c7"
        : status === "violation"
        ? "#ef4444"
        : status === "pass"
        ? "#22c55e"
        : status === "unverified"
        ? "#d97706"
        : "#64748b"
    }`,
    borderRadius: isFileNode ? "12px" : "8px",
    padding: "10px",
    fontSize: "12px",
    width: 220,
  };
}

function toFlowEdge(
  edge: GraphEdgeData & { count?: number },
  isContainment = false
): Edge {
  const isSwallowed = edge.passthroughStatus === "swallowed";
  const isUnverified = edge.passthroughStatus === "unverified";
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
    style: {
      stroke: isContainment
        ? "#94a3b8"
        : isSwallowed
        ? "#ef4444"
        : isUnverified
        ? "#d97706"
        : "#22c55e",
      strokeWidth: isContainment ? 1 : 2,
      ...(isContainment || isUnverified ? { strokeDasharray: "5 5" } : {}),
    },
    markerEnd: isContainment
      ? undefined
      : {
          type: MarkerType.ArrowClosed,
          color: isSwallowed ? "#ef4444" : isUnverified ? "#d97706" : "#22c55e",
        },
  };
}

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
  const containmentLayoutEdges = rawNodes.map((node) => ({
    source: fileNodeByPath.get(getNodeFilePath(node))?.id || "",
    target: node.id,
  }));
  const layoutEdges: LayoutEdge[] = [
    ...rawEdges,
    ...containmentLayoutEdges,
  ].filter((edge) => edge.source && edge.target);

  const initialPositions = new Map<string, Position>();
  fileNodes.forEach((node, index) => {
    const angle = index * Math.PI * (3 - Math.sqrt(5));
    const radius = 240 * Math.sqrt(index + 1);
    initialPositions.set(node.id, {
      x: Math.cos(angle) * radius,
      y: Math.sin(angle) * radius,
    });
    node.members.forEach((member, memberIndex) => {
      const memberAngle =
        (2 * Math.PI * memberIndex) / node.members.length - Math.PI / 2;
      const memberRadius = 160 + 35 * Math.sqrt(memberIndex);
      initialPositions.set(member.id, {
        x: Math.cos(angle) * radius + Math.cos(memberAngle) * memberRadius,
        y: Math.sin(angle) * radius + Math.sin(memberAngle) * memberRadius,
      });
    });
  });
  const positions = calculateForceLayout(
    layoutNodes,
    layoutEdges,
    280,
    260,
    initialPositions
  );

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
          : `${node.label}\nStatus: ${status.toUpperCase()}${
              node.failureReason ? `\n❌ ${node.failureReason}` : ""
            }`,
      },
      style: getNodeStyle(status, isFileNode),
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
  const clusterEdges: LayoutEdge[] = rawEdges.flatMap((edge) => {
    const sourceFile = fileForNodeId.get(edge.source);
    const targetFile = fileForNodeId.get(edge.target);
    if (!sourceFile || !targetFile || sourceFile === targetFile) return [];
    return [{
      source: clusterIdForFile(sourceFile),
      target: clusterIdForFile(targetFile),
    }];
  });
  const clusterPositions = calculateForceLayout(clusters, clusterEdges);
  const visibleNodes: PositionedNode[] = [];
  const renderedIdForNode = new Map<string, string>();
  const containmentEdges: GraphEdgeData[] = [];

  clusters.forEach((cluster) => {
    const baseCenter = clusterPositions.get(cluster.id) || { x: 0, y: 0 };
    const offset = options.clusterOffsets.get(cluster.filePath) || { x: 0, y: 0 };
    const center = { x: baseCenter.x + offset.x, y: baseCenter.y + offset.y };
    const expanded = options.expandedFiles.has(cluster.filePath);
    const violations = cluster.members.filter(
      (member) => member.status === "violation"
    ).length;

    if (!expanded) {
      visibleNodes.push({
        id: cluster.id,
        type: "default",
        position: center,
        data: {
          clusterKey: cluster.filePath,
          label: `${cluster.label}\n${cluster.members.length} nodes · ${violations} violations\nClick to expand`,
        },
        style: {
          background: violations ? "#fef2f2" : "#f8fafc",
          border: `2px solid ${violations ? "#ef4444" : "#64748b"}`,
          borderRadius: "12px",
          padding: "14px",
          fontSize: "13px",
          width: 230,
        },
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
        label: `${cluster.label}\n${cluster.members.length} nodes · ${violations} violations · click to collapse`,
      },
      style: {
        background: "#e0f2fe",
        border: "2px solid #0284c7",
        borderRadius: "12px",
        padding: "12px",
        fontSize: "12px",
        width: 220,
      },
    });

    const radius = Math.max(280, 80 * Math.sqrt(cluster.members.length));
    cluster.members.forEach((member, index) => {
      const angle = (2 * Math.PI * index) / cluster.members.length - Math.PI / 2;
      const position = {
        x: center.x + Math.cos(angle) * radius,
        y: center.y + Math.sin(angle) * radius,
      };
      renderedIdForNode.set(member.id, member.id);
      visibleNodes.push({
        id: member.id,
        type: "default",
        position,
        data: {
          label: `${member.label}\nStatus: ${member.status.toUpperCase()}${
            member.failureReason ? `\n❌ ${member.failureReason}` : ""
          }`,
        },
        style: getNodeStyle(member.status),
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

export function createGraphView(
  graphData: GraphData,
  options: GraphViewOptions
): GraphView {
  let rawNodes = graphData.nodes || [];
  let rawEdges = graphData.edges || [];
  const totalViolations = rawNodes.filter(
    (node) => node.status === "violation"
  ).length;
  const totalUnverified = rawNodes.filter(
    (node) => node.status === "unverified"
  ).length;
  let hiddenIsolatedNodes = 0;

  if (!options.showIsolatedFiles && options.mode === "all") {
    const connectedNodeIds = new Set<string>();
    rawEdges.forEach((edge) => {
      connectedNodeIds.add(edge.source);
      connectedNodeIds.add(edge.target);
    });
    const relevantNodes = rawNodes.filter(
      (node) =>
        connectedNodeIds.has(node.id) || node.status === "violation"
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
