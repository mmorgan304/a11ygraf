import assert from "node:assert/strict";
import test from "node:test";
import { createGraphView } from "../src/components/graphLayout.js";

test("assigns graph styling classes for node and edge statuses", () => {
  const graph = {
    nodes: [
      { id: "a::Broken", label: "Broken", filePath: "a", type: "component", status: "violation" },
      { id: "b::Passed", label: "Passed", filePath: "b", type: "component", status: "pass" },
      { id: "c::Unknown", label: "Unknown", filePath: "c", type: "component", status: "unverified" },
    ],
    edges: [
      { id: "blocked", source: "a::Broken", target: "b::Passed", passthroughStatus: "swallowed" },
      { id: "unknown", source: "a::Broken", target: "c::Unknown", passthroughStatus: "unverified" },
    ],
  };
  const options = { mode: "violations", showIsolatedFiles: false, expandedFiles: new Set(), clusterOffsets: new Map() };
  const view = createGraphView(graph, options);
  assert.match(view.nodes.find((node) => node.id === "a::Broken").className, /graph-node--violation/);
  assert.match(view.nodes.find((node) => node.id === "b::Passed").className, /graph-node--pass/);
  assert.match(view.nodes.find((node) => node.id === "c::Unknown").className, /graph-node--unverified/);
  assert.equal(view.edges.find((edge) => edge.id === "blocked").className, "graph-edge graph-edge--swallowed");
  assert.equal(view.edges.find((edge) => edge.id === "unknown").className, "graph-edge graph-edge--unverified");
  assert.equal(view.edges.find((edge) => edge.id === "blocked").markerEnd.color, "var(--graph-edge-swallowed)");
});

test("explains caller nodes without treating neutral as an accessibility rating", () => {
  const graph = {
    nodes: [
      { id: "app::Caller", label: "AppCard.tsx", filePath: "app", type: "page", status: "neutral" },
      { id: "icon::Icon", label: "Icon", filePath: "icon", type: "component", status: "violation" },
      { id: "other", label: "Other", filePath: "other", type: "component", status: "neutral" },
    ],
    edges: [{ id: "call", source: "app::Caller", target: "icon::Icon", passthroughStatus: "swallowed" }],
  };
  const options = { mode: "violations", showIsolatedFiles: true, expandedFiles: new Set(), clusterOffsets: new Map() };
  for (const view of [
    createGraphView(graph, options),
    createGraphView(graph, { ...options, mode: "all", expandedFiles: new Set(["app", "icon", "other"]) }),
  ]) {
    assert.equal(view.nodes.find((node) => node.id === "app::Caller").data.label,
      "AppCard.tsx\nCaller file");
    assert.match(view.nodes.find((node) => node.id === "icon::Icon").data.label, /Status: VIOLATION/);
  }
  const all = createGraphView(graph, { ...options, mode: "all", expandedFiles: new Set(["other"]) });
  assert.match(all.nodes.find((node) => node.id === "other").data.label, /Status: NOT RATED/);
  assert.equal(graph.nodes[0].status, "neutral");
});

test("places callers and their files above the related violations", () => {
  const graph = {
    nodes: [
      { id: "a::one", label: "One", filePath: "a", type: "component", status: "violation" },
      { id: "a::two", label: "Two", filePath: "a", type: "component", status: "violation" },
      { id: "b::caller", label: "Caller", filePath: "b", type: "page", status: "neutral" },
      { id: "c::three", label: "Three", filePath: "c", type: "component", status: "violation" },
    ],
    edges: [{ id: "call", source: "b::caller", target: "a::one", passthroughStatus: "swallowed" }],
  };
  const options = { mode: "violations", showIsolatedFiles: false, expandedFiles: new Set(), clusterOffsets: new Map() };
  const view = createGraphView(graph, options);
  const position = (id) => view.nodes.find((node) => node.id === id).position;
  for (const [file, members] of [["a", ["a::one", "a::two"]], ["b", ["b::caller"]], ["c", ["c::three"]]]) {
    for (const member of members) {
      assert.ok(position(member).y > position(`file:${file}`).y);
      assert.ok(view.edges.some((edge) => edge.source === `file:${file}` && edge.target === member));
    }
  }
  assert.ok(position("b::caller").y < position("a::one").y);
  assert.ok(view.edges.some((edge) => edge.id === "call"));
});

test("groups shared callers and multiple violations without duplicating nodes, even with cycles", () => {
  const graph = {
    nodes: [
      { id: "shared::caller", label: "Caller", filePath: "shared", type: "page", status: "neutral" },
      { id: "extra::caller", label: "Caller", filePath: "extra", type: "page", status: "neutral" },
      { id: "a::broken", label: "Broken A", filePath: "a", type: "component", status: "violation" },
      { id: "b::broken", label: "Broken B", filePath: "b", type: "component", status: "violation" },
      { id: "c::broken", label: "Broken C", filePath: "c", type: "component", status: "violation" },
    ],
    edges: [
      { id: "a", source: "shared::caller", target: "a::broken" },
      { id: "b", source: "shared::caller", target: "b::broken" },
      { id: "c", source: "extra::caller", target: "a::broken" },
      { id: "cycle", source: "a::broken", target: "shared::caller" },
    ],
  };
  const options = { mode: "violations", showIsolatedFiles: false, expandedFiles: new Set(), clusterOffsets: new Map() };
  const view = createGraphView(graph, options);
  const position = (id) => view.nodes.find((node) => node.id === id).position;
  assert.equal(view.nodes.length, 10);
  assert.equal(new Set(view.nodes.map((node) => node.id)).size, view.nodes.length);
  for (const id of ["a::broken", "b::broken"]) {
    assert.ok(position("shared::caller").y < position(id).y);
    assert.ok(position(`file:${id.split("::")[0]}`).y < position(id).y);
  }
  assert.ok(position("extra::caller").y < position("a::broken").y);
  assert.equal(view.edges.filter((edge) => ["a", "b", "c", "cycle"].includes(edge.id)).length, 4);
  for (const node of view.nodes) {
    assert.ok(Number.isFinite(node.position.x) && Number.isFinite(node.position.y));
  }
});

test("keeps a larger report's related callers above their violations", () => {
  const graph = { nodes: [], edges: [] };
  for (let index = 0; index < 40; index++) {
    const violation = `v${index}::broken`;
    graph.nodes.push({ id: violation, label: "Broken", filePath: `v${index}`, type: "component", status: "violation" });
    for (let caller = 0; caller < 3; caller++) {
      const source = `c${index}-${caller}::caller`;
      graph.nodes.push({ id: source, label: "Caller", filePath: `c${index}-${caller}`, type: "page", status: "neutral" });
      graph.edges.push({ id: `${source}->${violation}`, source, target: violation });
    }
  }
  const options = { mode: "violations", showIsolatedFiles: false, expandedFiles: new Set(), clusterOffsets: new Map() };
  const view = createGraphView(graph, options);
  const positions = new Map(view.nodes.map((node) => [node.id, node.position]));
  assert.equal(view.nodes.length, 320);
  assert.ok(graph.edges.every((edge) => positions.get(edge.source).y < positions.get(edge.target).y));
  assert.equal(new Set(view.nodes.map((node) => `${node.position.x},${node.position.y}`)).size, view.nodes.length);
});

test("places All Nodes caller files above their related component files across multiple hops", () => {
  const graph = {
    nodes: [
      { id: "page", label: "Page", filePath: "page", type: "page", status: "neutral" },
      { id: "wrapper", label: "Wrapper", filePath: "wrapper", type: "component", status: "pass" },
      { id: "target", label: "Target", filePath: "target", type: "component", status: "violation" },
    ],
    edges: [
      { id: "one", source: "page", target: "wrapper" },
      { id: "two", source: "wrapper", target: "target" },
    ],
  };
  const options = { mode: "all", showIsolatedFiles: false, expandedFiles: new Set(), clusterOffsets: new Map() };
  const collapsed = createGraphView(graph, options);
  const position = (id) => collapsed.nodes.find((node) => node.id === id).position;
  assert.ok(position("cluster:page").y < position("cluster:wrapper").y);
  assert.ok(position("cluster:wrapper").y < position("cluster:target").y);
  assert.equal(collapsed.edges.length, 2);

  const expanded = createGraphView(graph, { ...options, expandedFiles: new Set(["page", "wrapper", "target"]) });
  const expandedPosition = (id) => expanded.nodes.find((node) => node.id === id).position;
  for (const id of ["page", "wrapper", "target"]) {
    assert.ok(expandedPosition(`cluster:${id}`).y < expandedPosition(id).y);
    assert.ok(expanded.edges.some((edge) => edge.source === `cluster:${id}` && edge.target === id));
  }
  assert.ok(expandedPosition("page").y < expandedPosition("wrapper").y);
  assert.ok(expandedPosition("wrapper").y < expandedPosition("target").y);
  assert.ok(expanded.edges.some((edge) => edge.id === "one"));
  assert.ok(expanded.edges.some((edge) => edge.id === "two"));
});

test("reports testing and violation counts on collapsed and expanded file nodes", () => {
  const graph = {
    nodes: [
      { id: "unknown", label: "Unknown", filePath: "mixed", type: "component", status: "unverified" },
      { id: "broken", label: "Broken", filePath: "mixed", type: "component", status: "violation" },
      { id: "testing", label: "Testing", filePath: "testing", type: "component", status: "unverified" },
      { id: "passing", label: "Passing", filePath: "passing", type: "component", status: "pass" },
    ],
    edges: [],
  };
  const options = { mode: "all", showIsolatedFiles: false, expandedFiles: new Set(), clusterOffsets: new Map() };
  for (const expandedFiles of [new Set(), new Set(["mixed", "testing"])]) {
    const view = createGraphView(graph, { ...options, expandedFiles });
    const mixed = view.nodes.find((node) => node.id === "cluster:mixed");
    const testing = view.nodes.find((node) => node.id === "cluster:testing");
    assert.match(mixed.data.label, /2 nodes · 1 violations\n1 need testing/);
    assert.match(mixed.className, /graph-cluster--violation/);
    assert.match(mixed.className, /graph-cluster--unverified/);
    assert.match(testing.data.label, /1 nodes · 0 violations\n1 need testing/);
    assert.match(testing.className, /graph-cluster--unverified/);
    assert.doesNotMatch(testing.className, /graph-cluster--violation/);
    assert.equal(view.nodes.some((node) => node.id === "cluster:passing"), false);
  }
});

test("keeps cycles together and positions their downstream files below them", () => {
  const graph = {
    nodes: ["a", "b", "c"].map((id) => ({ id, label: id, filePath: id, type: "component", status: "pass" })),
    edges: [
      { id: "ab", source: "a", target: "b" },
      { id: "ba", source: "b", target: "a" },
      { id: "bc", source: "b", target: "c" },
    ],
  };
  const view = createGraphView(graph, { mode: "all", showIsolatedFiles: false, expandedFiles: new Set(), clusterOffsets: new Map() });
  const position = (id) => view.nodes.find((node) => node.id === `cluster:${id}`).position;
  assert.equal(position("a").y, position("b").y);
  assert.ok(position("c").y > position("b").y);
  assert.equal(view.edges.length, 3);
});

test("lays out a large All Nodes graph with shared targets without overlapping files", () => {
  const graph = { nodes: [], edges: [] };
  for (let index = 0; index < 120; index++) {
    graph.nodes.push({ id: `caller${index}`, label: "Caller", filePath: `caller${index}`, type: "page", status: "neutral" });
    graph.edges.push({ id: `edge${index}`, source: `caller${index}`, target: `target${index % 3}` });
  }
  for (let index = 0; index < 3; index++) {
    graph.nodes.push({ id: `target${index}`, label: "Target", filePath: `target${index}`, type: "component", status: "pass" });
  }
  const view = createGraphView(graph, { mode: "all", showIsolatedFiles: false, expandedFiles: new Set(), clusterOffsets: new Map() });
  const positions = new Map(view.nodes.map((node) => [node.id, node.position]));
  assert.equal(view.nodes.length, graph.nodes.length);
  assert.equal(view.edges.length, graph.edges.length);
  for (const edge of graph.edges) {
    assert.ok(positions.get(`cluster:${edge.source}`).y < positions.get(`cluster:${edge.target}`).y);
  }
  for (let i = 0; i < view.nodes.length; i++) {
    const a = view.nodes[i].position;
    assert.ok(Number.isFinite(a.x) && Number.isFinite(a.y));
    for (let j = i + 1; j < view.nodes.length; j++) {
      const b = view.nodes[j].position;
      assert.ok(Math.abs(a.x - b.x) >= 300 || Math.abs(a.y - b.y) >= 110);
    }
  }
});

test("keeps expanded members below their file without overlapping and applies file offsets", () => {
  const nodes = Array.from({ length: 10 }, (_, index) => ({
    id: `item${index}`, label: `Component ${index}`, filePath: "file", type: "component", status: "violation",
    failureReason: "long explanation ".repeat(index + 1),
  }));
  const options = { mode: "all", showIsolatedFiles: true, expandedFiles: new Set(["file"]), clusterOffsets: new Map() };
  const original = createGraphView({ nodes, edges: [] }, options);
  const shifted = createGraphView({ nodes, edges: [] }, { ...options, clusterOffsets: new Map([["file", { x: 70, y: 30 }]]) });
  const file = original.nodes.find((node) => node.id === "cluster:file");
  for (const member of nodes) {
    const node = original.nodes.find((candidate) => candidate.id === member.id);
    const moved = shifted.nodes.find((candidate) => candidate.id === member.id);
    assert.ok(node.position.y > file.position.y);
    assert.deepEqual(moved.position, { x: node.position.x + 70, y: node.position.y + 30 });
  }
  assert.equal(new Set(original.nodes.map((node) => `${node.position.x},${node.position.y}`)).size, original.nodes.length);
  assert.equal(original.edges.length, nodes.length);
});
