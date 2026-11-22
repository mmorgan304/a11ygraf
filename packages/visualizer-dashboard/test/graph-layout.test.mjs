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
