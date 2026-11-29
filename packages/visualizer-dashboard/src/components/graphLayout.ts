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
  line?: number;
  column?: number;
  trace?: string[];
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

function getNodeLabel(node: GraphNodeData): string {
  const status =
    node.status === "unverified" ? "NEEDS TESTING" : node.status.toUpperCase();
  const reason = node.failureReason
    ? `\n${node.status === "unverified" ? "Testing note: " : "❌ "}${node.failureReason}`
    : "";
  return `${node.label}\nStatus: ${status}${reason}`;
}

function getNodeClassName(
  status: GraphNodeData["status"],
  isFileNode = false
): string {
  return `graph-node graph-node--${isFileNode ? "file" : status}`;
}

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

function calculateViolationLayout(
  nodes: ViolationLayoutNode[],
  edges: LayoutEdge[]
): Map<string, Position> {
  const nodeById = new Map(nodes.map((node) => [node.id, node]));
  const neighbors = new Map(nodes.map((node) => [node.id, new Set<string>()]));
  for (const edge of edges) {
    if (!nodeById.has(edge.source) || !nodeById.has(edge.target)) continue;
    neighbors.get(edge.source)?.add(edge.target);
    neighbors.get(edge.target)?.add(edge.source);
  }

  const components: ViolationLayoutNode[][] = [];
  const visited = new Set<string>();
  for (const node of nodes) {
    if (visited.has(node.id)) continue;
    const component: ViolationLayoutNode[] = [];
    const pending = [node.id];
    visited.add(node.id);
    while (pending.length) {
      const current = pending.pop()!;
      component.push(nodeById.get(current)!);
      for (const neighbor of neighbors.get(current) || []) {
        if (!visited.has(neighbor)) {
          visited.add(neighbor);
          pending.push(neighbor);
        }
      }
    }
    components.push(component);
  }

  const spacing = 320;
  const componentGap = 160;
  const targetRowWidth = Math.max(1000, Math.sqrt(nodes.length) * 500);
  const positions = new Map<string, Position>();
  let nextX = 0;
  let rowY = 0;
  let rowHeight = 0;

  for (const component of components) {
    const files = component.filter((node): node is FileCluster => "members" in node);
    const violations = component.filter((node) => !("members" in node) && node.status === "violation");
    const callers = component.filter((node) => !("members" in node) && node.status !== "violation");
    const byId = (a: LayoutNode, b: LayoutNode) => a.id.localeCompare(b.id);
    violations.sort(byId);
    const violationIndex = new Map(violations.map((node, index) => [node.id, index]));
    const neighborIndexes = new Map(callers.map((node) => {
      let first = Number.POSITIVE_INFINITY;
      for (const id of neighbors.get(node.id) || []) {
        first = Math.min(first, violationIndex.get(id) ?? Number.POSITIVE_INFINITY);
      }
      return [node.id, first];
    }));
    callers.sort((a, b) => neighborIndexes.get(a.id)! - neighborIndexes.get(b.id)! || byId(a, b));
    const width = Math.max(files.length, callers.length, violations.length, 1) * spacing;
    if (nextX > 0 && nextX + width > targetRowWidth) {
      nextX = 0;
      rowY += rowHeight;
      rowHeight = 0;
    }

    const centeredX = (index: number, count: number) =>
      nextX + (width - count * spacing) / 2 + index * spacing;
    const memberX = new Map<string, number>();
    callers.forEach((node, index) => memberX.set(node.id, centeredX(index, callers.length)));
    violations.forEach((node, index) => memberX.set(node.id, centeredX(index, violations.length)));
    const fileCenter = (file: FileCluster) => {
      const xs = file.members.flatMap((member) => memberX.has(member.id) ? [memberX.get(member.id)!] : []);
      return xs.reduce((sum, x) => sum + x, 0) / xs.length;
    };
    files.sort((a, b) => fileCenter(a) - fileCenter(b) || byId(a, b));

    const estimatedHeight = (node: ViolationLayoutNode) => {
      const text = "members" in node ? node.label : getNodeLabel(node);
      return 50 + Math.ceil(text.length / 16) * 18;
    };
    const maxHeight = (items: ViolationLayoutNode[], minimum: number) =>
      items.reduce((height, item) => Math.max(height, estimatedHeight(item)), minimum);
    const fileHeight = maxHeight(files, 80);
    const callerHeight = maxHeight(callers, 0);
    const violationHeight = maxHeight(violations, 0);
    const callerY = rowY + fileHeight + 100;
    const violationY = callerY + callerHeight + 120;
    files.forEach((node, index) =>
      positions.set(node.id, { x: centeredX(index, files.length), y: rowY })
    );
    callers.forEach((node) =>
      positions.set(node.id, { x: memberX.get(node.id)!, y: callerY })
    );
    violations.forEach((node) =>
      positions.set(node.id, { x: memberX.get(node.id)!, y: violationY })
    );
    rowHeight = Math.max(rowHeight, violationY - rowY + violationHeight + 160);
    nextX += width + componentGap;
  }
  return positions;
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

interface ClusterSize {
  width: number;
  height: number;
  memberPositions: Position[];
}

function getClusterSize(cluster: FileCluster, expanded: boolean): ClusterSize {
  if (!expanded) return { width: 300, height: 110, memberPositions: [] };
  const columns = Math.min(4, cluster.members.length);
  const width = Math.max(300, columns * 300);
  const memberPositions: Position[] = [];
  let rowY = 180;
  for (let start = 0; start < cluster.members.length; start += columns) {
    const row = cluster.members.slice(start, start + columns);
    const rowHeight = row.reduce(
      (height, member) => Math.max(height, 50 + Math.ceil(getNodeLabel(member).length / 16) * 18),
      80
    );
    row.forEach((_, index) =>
      memberPositions.push({ x: (width - row.length * 300) / 2 + index * 300, y: rowY })
    );
    rowY += rowHeight + 80;
  }
  return { width, height: rowY, memberPositions };
}

/** Places connected file clusters in top-down dependency layers, keeping cycles together. */
function calculateClusterLayout(
  clusters: FileCluster[],
  edges: LayoutEdge[],
  expandedFiles: Set<string>
): { positions: Map<string, Position>; sizes: Map<string, ClusterSize> } {
  const byId = new Map(clusters.map((cluster) => [cluster.id, cluster]));
  const outgoing = new Map(clusters.map((cluster) => [cluster.id, new Set<string>()]));
  const incoming = new Map(clusters.map((cluster) => [cluster.id, new Set<string>()]));
  for (const { source, target } of edges) {
    if (!byId.has(source) || !byId.has(target) || source === target) continue;
    outgoing.get(source)!.add(target);
    incoming.get(target)!.add(source);
  }

  const visited = new Set<string>();
  const finishOrder: string[] = [];
  for (const cluster of clusters) {
    if (visited.has(cluster.id)) continue;
    visited.add(cluster.id);
    const stack = [{ id: cluster.id, children: [...outgoing.get(cluster.id)!], index: 0 }];
    while (stack.length) {
      const current = stack[stack.length - 1];
      if (current.index === current.children.length) {
        finishOrder.push(current.id);
        stack.pop();
        continue;
      }
      const next = current.children[current.index++];
      if (visited.has(next)) continue;
      visited.add(next);
      stack.push({ id: next, children: [...outgoing.get(next)!], index: 0 });
    }
  }

  const componentFor = new Map<string, number>();
  const components: string[][] = [];
  for (const id of finishOrder.reverse()) {
    if (componentFor.has(id)) continue;
    const index = components.length;
    const members: string[] = [];
    const pending = [id];
    componentFor.set(id, index);
    while (pending.length) {
      const current = pending.pop()!;
      members.push(current);
      for (const next of incoming.get(current)!) {
        if (componentFor.has(next)) continue;
        componentFor.set(next, index);
        pending.push(next);
      }
    }
    components.push(members);
  }

  const componentEdges = components.map(() => new Set<number>());
  const indegree = components.map(() => 0);
  for (const { source, target } of edges) {
    const from = componentFor.get(source);
    const to = componentFor.get(target);
    if (from === undefined || to === undefined || from === to || componentEdges[from].has(to)) continue;
    componentEdges[from].add(to);
    indegree[to]++;
  }
  const ranks = components.map(() => 0);
  const ready = components.flatMap((_, index) => indegree[index] === 0 ? [index] : []);
  for (let index = 0; index < ready.length; index++) {
    const current = ready[index];
    for (const next of componentEdges[current]) {
      ranks[next] = Math.max(ranks[next], ranks[current] + 1);
      if (--indegree[next] === 0) ready.push(next);
    }
  }

  const groups: FileCluster[][] = [];
  const grouped = new Set<string>();
  for (const cluster of clusters) {
    if (grouped.has(cluster.id)) continue;
    const group: FileCluster[] = [];
    const pending = [cluster.id];
    grouped.add(cluster.id);
    while (pending.length) {
      const id = pending.pop()!;
      group.push(byId.get(id)!);
      for (const next of [...outgoing.get(id)!, ...incoming.get(id)!]) {
        if (grouped.has(next)) continue;
        grouped.add(next);
        pending.push(next);
      }
    }
    groups.push(group);
  }

  const sizes = new Map(clusters.map((cluster) => [
    cluster.id, getClusterSize(cluster, expandedFiles.has(cluster.filePath)),
  ]));
  const positions = new Map<string, Position>();
  const rowLimit = Math.max(1200, Math.min(4800, Math.sqrt(clusters.length) * 420));
  let nextX = 0;
  let groupY = 0;
  let groupRowHeight = 0;
  for (const group of groups) {
    const layers = new Map<number, FileCluster[]>();
    for (const cluster of group) {
      const rank = ranks[componentFor.get(cluster.id)!];
      const layer = layers.get(rank) || [];
      layer.push(cluster);
      layers.set(rank, layer);
    }
    const rows: FileCluster[][] = [];
    for (const [, layer] of [...layers.entries()].sort(([a], [b]) => a - b)) {
      layer.sort((a, b) => {
        const aTarget = [...outgoing.get(a.id)!].sort()[0] || a.id;
        const bTarget = [...outgoing.get(b.id)!].sort()[0] || b.id;
        return aTarget.localeCompare(bTarget) || a.id.localeCompare(b.id);
      });
      let row: FileCluster[] = [];
      let width = 0;
      for (const cluster of layer) {
        const clusterWidth = sizes.get(cluster.id)!.width;
        if (row.length && width + clusterWidth > rowLimit) {
          rows.push(row);
          row = [];
          width = 0;
        }
        row.push(cluster);
        width += clusterWidth;
      }
      if (row.length) rows.push(row);
    }
    const rowWidth = (row: FileCluster[]) =>
      row.reduce((width, cluster) => width + sizes.get(cluster.id)!.width, 0);
    const groupWidth = rows.reduce((width, row) => Math.max(width, rowWidth(row)), 0);
    if (nextX > 0 && nextX + groupWidth > rowLimit) {
      nextX = 0;
      groupY += groupRowHeight;
      groupRowHeight = 0;
    }
    let localY = 0;
    for (const row of rows) {
      let localX = (groupWidth - rowWidth(row)) / 2;
      let height = 0;
      for (const cluster of row) {
        const size = sizes.get(cluster.id)!;
        positions.set(cluster.id, { x: nextX + localX, y: groupY + localY });
        localX += size.width;
        height = Math.max(height, size.height);
      }
      localY += height + 160;
    }
    groupRowHeight = Math.max(groupRowHeight, localY + 120);
    nextX += groupWidth + 180;
  }
  return { positions, sizes };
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
  const { positions: clusterPositions, sizes: clusterSizes } = calculateClusterLayout(
    clusters, clusterEdges, options.expandedFiles
  );
  const visibleNodes: PositionedNode[] = [];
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
