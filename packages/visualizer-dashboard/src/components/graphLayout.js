import { MarkerType } from "@xyflow/react";
const forceLayoutCache = new Map();
const maxForceLayoutCacheEntries = 12;
function calculateForceLayout(nodes, edges, linkDistance = 500, collisionDistance = 400, initialPositions) {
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
        const buckets = new Map();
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
                    const neighbors = buckets.get(`${cellX + offsetX},${cellY + offsetY}`) || [];
                    neighbors.forEach((second) => {
                        if (second <= first)
                            return;
                        const dx = position.x - positions[second].x;
                        const dy = position.y - positions[second].y;
                        const distanceSquared = Math.max(dx * dx + dy * dy, 1);
                        const distance = Math.sqrt(distanceSquared);
                        const collisionForce = distance < collisionDistance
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
    const result = new Map(nodes.map((node, index) => [node.id, positions[index]]));
    forceLayoutCache.set(cacheKey, result);
    while (forceLayoutCache.size > maxForceLayoutCacheEntries) {
        const oldestKey = forceLayoutCache.keys().next().value;
        if (oldestKey === undefined)
            break;
        forceLayoutCache.delete(oldestKey);
    }
    return result;
}
function getNodeFilePath(node) {
    return node.filePath || node.id.split("::")[0] || node.id;
}
function getNodeLabel(node) {
    const status = node.status === "unverified" ? "NEEDS TESTING" : node.status.toUpperCase();
    const reason = node.failureReason
        ? `\n${node.status === "unverified" ? "Testing note: " : "❌ "}${node.failureReason}`
        : "";
    return `${node.label}\nStatus: ${status}${reason}`;
}
function getNodeClassName(status, isFileNode = false) {
    return `graph-node graph-node--${isFileNode ? "file" : status}`;
}
function toFlowEdge(edge, isContainment = false) {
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
function getViolationView(rawNodes, rawEdges, totalViolations, totalUnverified, hiddenIsolatedNodes, includeFileAnchors = true) {
    const fileGroups = new Map();
    rawNodes.forEach((node) => {
        const filePath = getNodeFilePath(node);
        const group = fileGroups.get(filePath) || [];
        group.push(node);
        fileGroups.set(filePath, group);
    });
    const fileNodes = includeFileAnchors
        ? [...fileGroups.entries()].map(([filePath, members]) => ({
            id: `file:${filePath}`,
            label: filePath.split(/[\\/]/).pop() || filePath,
            filePath,
            type: "file",
            status: "neutral",
            members,
        }))
        : [];
    const fileNodeByPath = new Map(fileNodes.map((node) => [node.filePath, node]));
    const layoutNodes = [...fileNodes, ...rawNodes];
    const containmentLayoutEdges = rawNodes.map((node) => ({
        source: fileNodeByPath.get(getNodeFilePath(node))?.id || "",
        target: node.id,
    }));
    const layoutEdges = [
        ...rawEdges,
        ...containmentLayoutEdges,
    ].filter((edge) => edge.source && edge.target);
    const initialPositions = new Map();
    fileNodes.forEach((node, index) => {
        const angle = index * Math.PI * (3 - Math.sqrt(5));
        const radius = 240 * Math.sqrt(index + 1);
        initialPositions.set(node.id, {
            x: Math.cos(angle) * radius,
            y: Math.sin(angle) * radius,
        });
        node.members.forEach((member, memberIndex) => {
            const memberAngle = (2 * Math.PI * memberIndex) / node.members.length - Math.PI / 2;
            const memberRadius = 160 + 35 * Math.sqrt(memberIndex);
            initialPositions.set(member.id, {
                x: Math.cos(angle) * radius + Math.cos(memberAngle) * memberRadius,
                y: Math.sin(angle) * radius + Math.sin(memberAngle) * memberRadius,
            });
        });
    });
    const positions = calculateForceLayout(layoutNodes, layoutEdges, 280, 260, initialPositions);
    const nodes = layoutNodes.map((node) => {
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
    const edges = [
        ...rawEdges.map((edge) => toFlowEdge(edge)),
        ...containmentLayoutEdges.map((edge, index) => toFlowEdge({
            id: `e-${edge.source}-${edge.target}-contains`,
            ...edge,
        }, true)),
    ];
    return {
        nodes,
        edges,
        totalViolations,
        totalUnverified,
        hiddenIsolatedNodes,
    };
}
function getClusterView(rawNodes, rawEdges, options, totalViolations, totalUnverified, hiddenIsolatedNodes) {
    const fileGroups = new Map();
    const fileForNodeId = new Map();
    rawNodes.forEach((node) => {
        const filePath = getNodeFilePath(node);
        const group = fileGroups.get(filePath) || [];
        group.push(node);
        fileGroups.set(filePath, group);
        fileForNodeId.set(node.id, filePath);
    });
    const clusters = [...fileGroups.entries()].map(([filePath, members]) => ({
        id: `cluster:${filePath}`,
        label: filePath.split(/[\\/]/).pop() || filePath,
        filePath,
        type: "file",
        status: "neutral",
        members,
    }));
    const clusterIdForFile = (filePath) => `cluster:${filePath}`;
    const clusterEdges = rawEdges.flatMap((edge) => {
        const sourceFile = fileForNodeId.get(edge.source);
        const targetFile = fileForNodeId.get(edge.target);
        if (!sourceFile || !targetFile || sourceFile === targetFile)
            return [];
        return [{
                source: clusterIdForFile(sourceFile),
                target: clusterIdForFile(targetFile),
            }];
    });
    const clusterPositions = calculateForceLayout(clusters, clusterEdges);
    const visibleNodes = [];
    const renderedIdForNode = new Map();
    const containmentEdges = [];
    clusters.forEach((cluster) => {
        const baseCenter = clusterPositions.get(cluster.id) || { x: 0, y: 0 };
        const offset = options.clusterOffsets.get(cluster.filePath) || { x: 0, y: 0 };
        const center = { x: baseCenter.x + offset.x, y: baseCenter.y + offset.y };
        const expanded = options.expandedFiles.has(cluster.filePath);
        const violations = cluster.members.filter((member) => member.status === "violation").length;
        if (!expanded) {
            visibleNodes.push({
                id: cluster.id,
                type: "default",
                position: center,
                data: {
                    clusterKey: cluster.filePath,
                    label: `${cluster.label}\n${cluster.members.length} nodes · ${violations} violations\nClick to expand`,
                },
                className: `graph-cluster${violations ? " graph-cluster--violation" : ""}`,
            });
            cluster.members.forEach((member) => renderedIdForNode.set(member.id, cluster.id));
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
            className: "graph-cluster graph-cluster--expanded",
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
    const collapsedEdges = new Map();
    const renderedEdges = [];
    rawEdges.forEach((edge) => {
        const source = renderedIdForNode.get(edge.source);
        const target = renderedIdForNode.get(edge.target);
        if (!source || !target || source === target)
            return;
        const sourceFile = fileForNodeId.get(edge.source);
        const targetFile = fileForNodeId.get(edge.target);
        const sourceCollapsed = !options.expandedFiles.has(sourceFile || "");
        const targetCollapsed = !options.expandedFiles.has(targetFile || "");
        if (sourceCollapsed && targetCollapsed) {
            const key = `${source}->${target}`;
            const existing = collapsedEdges.get(key);
            if (existing) {
                existing.count += 1;
                if (edge.passthroughStatus === "swallowed" ||
                    (edge.passthroughStatus === "unverified" &&
                        existing.passthroughStatus !== "swallowed")) {
                    existing.passthroughStatus = edge.passthroughStatus;
                }
            }
            else {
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
    const edges = [
        ...[...renderedEdges, ...collapsedEdges.values()].map((edge) => toFlowEdge(edge)),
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
export function createGraphView(graphData, options) {
    let rawNodes = graphData.nodes || [];
    let rawEdges = graphData.edges || [];
    const totalViolations = rawNodes.filter((node) => node.status === "violation").length;
    const totalUnverified = rawNodes.filter((node) => node.status === "unverified").length;
    let hiddenIsolatedNodes = 0;
    if (!options.showIsolatedFiles && options.mode === "all") {
        const connectedNodeIds = new Set();
        rawEdges.forEach((edge) => {
            connectedNodeIds.add(edge.source);
            connectedNodeIds.add(edge.target);
        });
        const relevantNodes = rawNodes.filter((node) => connectedNodeIds.has(node.id) || node.status === "violation");
        hiddenIsolatedNodes = rawNodes.length - relevantNodes.length;
        rawNodes = relevantNodes;
    }
    if (options.mode !== "all") {
        const focusedStatus = options.mode === "violations" ? "violation" : "unverified";
        const focusedIds = new Set(rawNodes
            .filter((node) => node.status === focusedStatus)
            .map((node) => node.id));
        if (options.mode === "unverified") {
            rawNodes = rawNodes.filter((node) => focusedIds.has(node.id));
            rawEdges = rawEdges.filter((edge) => focusedIds.has(edge.source) && focusedIds.has(edge.target));
            return getViolationView(rawNodes, rawEdges, totalViolations, totalUnverified, hiddenIsolatedNodes, false);
        }
        rawEdges = rawEdges.filter((edge) => focusedIds.has(edge.source) || focusedIds.has(edge.target));
        const connectedNodeIds = new Set(focusedIds);
        rawEdges.forEach((edge) => {
            connectedNodeIds.add(edge.source);
            connectedNodeIds.add(edge.target);
        });
        rawNodes = rawNodes.filter((node) => connectedNodeIds.has(node.id));
        return getViolationView(rawNodes, rawEdges, totalViolations, totalUnverified, hiddenIsolatedNodes);
    }
    return getClusterView(rawNodes, rawEdges, options, totalViolations, totalUnverified, hiddenIsolatedNodes);
}
