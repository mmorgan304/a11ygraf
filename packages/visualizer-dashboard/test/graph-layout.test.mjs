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
