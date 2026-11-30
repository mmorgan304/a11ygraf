import { getNodeLabel } from "./graphLabels.js";
const forceLayoutCache = new Map();
const maxForceLayoutCacheEntries = 12;
/** Positions an unclustered graph with bounded force simulation and caching. */
export function calculateForceLayout(nodes, edges, linkDistance = 500, collisionDistance = 400, initialPositions) {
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
    // A deterministic spiral spreads nodes before forces are applied.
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
        // Restrict pairwise collision checks to adjacent spatial buckets.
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
        // Reduce movement over time so the layout settles.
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
/** Places each connected group of source files, callers, and findings in rows. */
export function calculateViolationLayout(nodes, edges) {
    const nodeById = new Map(nodes.map((node) => [node.id, node]));
    const neighbors = new Map(nodes.map((node) => [node.id, new Set()]));
    for (const edge of edges) {
        if (!nodeById.has(edge.source) || !nodeById.has(edge.target))
            continue;
        neighbors.get(edge.source)?.add(edge.target);
        neighbors.get(edge.target)?.add(edge.source);
    }
    // Treat edges as undirected here to pack each related finding group together.
    const components = [];
    const visited = new Set();
    for (const node of nodes) {
        if (visited.has(node.id))
            continue;
        const component = [];
        const pending = [node.id];
        visited.add(node.id);
        while (pending.length) {
            const current = pending.pop();
            component.push(nodeById.get(current));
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
    const positions = new Map();
    let nextX = 0;
    let rowY = 0;
    let rowHeight = 0;
    for (const component of components) {
        const files = component.filter((node) => "members" in node);
        const violations = component.filter((node) => !("members" in node) && node.status === "violation");
        const callers = component.filter((node) => !("members" in node) && node.status !== "violation");
        const byId = (a, b) => a.id.localeCompare(b.id);
        violations.sort(byId);
        const violationIndex = new Map(violations.map((node, index) => [node.id, index]));
        const neighborIndexes = new Map(callers.map((node) => {
            let first = Number.POSITIVE_INFINITY;
            for (const id of neighbors.get(node.id) || []) {
                first = Math.min(first, violationIndex.get(id) ?? Number.POSITIVE_INFINITY);
            }
            return [node.id, first];
        }));
        callers.sort((a, b) => neighborIndexes.get(a.id) - neighborIndexes.get(b.id) || byId(a, b));
        const width = Math.max(files.length, callers.length, violations.length, 1) * spacing;
        if (nextX > 0 && nextX + width > targetRowWidth) {
            nextX = 0;
            rowY += rowHeight;
            rowHeight = 0;
        }
        const centeredX = (index, count) => nextX + (width - count * spacing) / 2 + index * spacing;
        const memberX = new Map();
        callers.forEach((node, index) => memberX.set(node.id, centeredX(index, callers.length)));
        violations.forEach((node, index) => memberX.set(node.id, centeredX(index, violations.length)));
        const fileCenter = (file) => {
            const xs = file.members.flatMap((member) => memberX.has(member.id) ? [memberX.get(member.id)] : []);
            return xs.reduce((sum, x) => sum + x, 0) / xs.length;
        };
        files.sort((a, b) => fileCenter(a) - fileCenter(b) || byId(a, b));
        // Estimate wrapped text height so adjacent rows have room for long reasons.
        const estimatedHeight = (node) => {
            const text = "members" in node ? node.label : getNodeLabel(node);
            return 50 + Math.ceil(text.length / 16) * 18;
        };
        const maxHeight = (items, minimum) => items.reduce((height, item) => Math.max(height, estimatedHeight(item)), minimum);
        const fileHeight = maxHeight(files, 80);
        const callerHeight = maxHeight(callers, 0);
        const violationHeight = maxHeight(violations, 0);
        const callerY = rowY + fileHeight + 100;
        const violationY = callerY + callerHeight + 120;
        files.forEach((node, index) => positions.set(node.id, { x: centeredX(index, files.length), y: rowY }));
        callers.forEach((node) => positions.set(node.id, { x: memberX.get(node.id), y: callerY }));
        violations.forEach((node) => positions.set(node.id, { x: memberX.get(node.id), y: violationY }));
        rowHeight = Math.max(rowHeight, violationY - rowY + violationHeight + 160);
        nextX += width + componentGap;
    }
    return positions;
}
/** Estimates a file cluster's dimensions and member positions for the current expansion state. */
function getClusterSize(cluster, expanded) {
    if (!expanded)
        return { width: 300, height: 110, memberPositions: [] };
    const columns = Math.min(4, cluster.members.length);
    const width = Math.max(300, columns * 300);
    const memberPositions = [];
    let rowY = 180;
    for (let start = 0; start < cluster.members.length; start += columns) {
        const row = cluster.members.slice(start, start + columns);
        const rowHeight = row.reduce((height, member) => Math.max(height, 50 + Math.ceil(getNodeLabel(member).length / 16) * 18), 80);
        row.forEach((_, index) => memberPositions.push({ x: (width - row.length * 300) / 2 + index * 300, y: rowY }));
        rowY += rowHeight + 80;
    }
    return { width, height: rowY, memberPositions };
}
/** Places connected file clusters in top-down dependency layers, keeping cycles together. */
export function calculateClusterLayout(clusters, edges, expandedFiles) {
    const byId = new Map(clusters.map((cluster) => [cluster.id, cluster]));
    const outgoing = new Map(clusters.map((cluster) => [cluster.id, new Set()]));
    const incoming = new Map(clusters.map((cluster) => [cluster.id, new Set()]));
    for (const { source, target } of edges) {
        if (!byId.has(source) || !byId.has(target) || source === target)
            continue;
        outgoing.get(source).add(target);
        incoming.get(target).add(source);
    }
    // Condense strongly connected files before assigning dependency layers.
    const visited = new Set();
    const finishOrder = [];
    for (const cluster of clusters) {
        if (visited.has(cluster.id))
            continue;
        visited.add(cluster.id);
        const stack = [{ id: cluster.id, children: [...outgoing.get(cluster.id)], index: 0 }];
        while (stack.length) {
            const current = stack[stack.length - 1];
            if (current.index === current.children.length) {
                finishOrder.push(current.id);
                stack.pop();
                continue;
            }
            const next = current.children[current.index++];
            if (visited.has(next))
                continue;
            visited.add(next);
            stack.push({ id: next, children: [...outgoing.get(next)], index: 0 });
        }
    }
    // Traverse incoming links in reverse finish order to find each dependency cycle.
    const componentFor = new Map();
    const components = [];
    for (const id of finishOrder.reverse()) {
        if (componentFor.has(id))
            continue;
        const index = components.length;
        const members = [];
        const pending = [id];
        componentFor.set(id, index);
        while (pending.length) {
            const current = pending.pop();
            members.push(current);
            for (const next of incoming.get(current)) {
                if (componentFor.has(next))
                    continue;
                componentFor.set(next, index);
                pending.push(next);
            }
        }
        components.push(members);
    }
    const componentEdges = components.map(() => new Set());
    const indegree = components.map(() => 0);
    for (const { source, target } of edges) {
        const from = componentFor.get(source);
        const to = componentFor.get(target);
        if (from === undefined || to === undefined || from === to || componentEdges[from].has(to))
            continue;
        componentEdges[from].add(to);
        indegree[to]++;
    }
    // Rank the condensed acyclic graph so callers precede their dependencies.
    const ranks = components.map(() => 0);
    const ready = components.flatMap((_, index) => indegree[index] === 0 ? [index] : []);
    for (let index = 0; index < ready.length; index++) {
        const current = ready[index];
        for (const next of componentEdges[current]) {
            ranks[next] = Math.max(ranks[next], ranks[current] + 1);
            if (--indegree[next] === 0)
                ready.push(next);
        }
    }
    // Pack disconnected dependency groups independently, allowing rows to wrap.
    const groups = [];
    const grouped = new Set();
    for (const cluster of clusters) {
        if (grouped.has(cluster.id))
            continue;
        const group = [];
        const pending = [cluster.id];
        grouped.add(cluster.id);
        while (pending.length) {
            const id = pending.pop();
            group.push(byId.get(id));
            for (const next of [...outgoing.get(id), ...incoming.get(id)]) {
                if (grouped.has(next))
                    continue;
                grouped.add(next);
                pending.push(next);
            }
        }
        groups.push(group);
    }
    const sizes = new Map(clusters.map((cluster) => [
        cluster.id, getClusterSize(cluster, expandedFiles.has(cluster.filePath)),
    ]));
    const positions = new Map();
    const rowLimit = Math.max(1200, Math.min(4800, Math.sqrt(clusters.length) * 420));
    const firstTarget = new Map(clusters.map((cluster) => [cluster.id, [...outgoing.get(cluster.id)].sort()[0] || cluster.id]));
    let nextX = 0;
    let groupY = 0;
    let groupRowHeight = 0;
    for (const group of groups) {
        const layers = new Map();
        for (const cluster of group) {
            const rank = ranks[componentFor.get(cluster.id)];
            const layer = layers.get(rank) || [];
            layer.push(cluster);
            layers.set(rank, layer);
        }
        const rows = [];
        for (const [, layer] of [...layers.entries()].sort(([a], [b]) => a - b)) {
            layer.sort((a, b) => {
                const aTarget = firstTarget.get(a.id);
                const bTarget = firstTarget.get(b.id);
                return aTarget.localeCompare(bTarget) || a.id.localeCompare(b.id);
            });
            let row = [];
            let width = 0;
            for (const cluster of layer) {
                const clusterWidth = sizes.get(cluster.id).width;
                if (row.length && width + clusterWidth > rowLimit) {
                    rows.push(row);
                    row = [];
                    width = 0;
                }
                row.push(cluster);
                width += clusterWidth;
            }
            if (row.length)
                rows.push(row);
        }
        const rowWidth = (row) => row.reduce((width, cluster) => width + sizes.get(cluster.id).width, 0);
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
                const size = sizes.get(cluster.id);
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
