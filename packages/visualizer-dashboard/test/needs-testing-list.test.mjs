import assert from "node:assert/strict";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createNeedsTestingReport, NeedsTestingList } from "../src/components/NeedsTestingList.js";

function renderReason(failureReason) {
  return renderToStaticMarkup(
    React.createElement(NeedsTestingList, {
      nodes: [{ id: "example.tsx::Widget", label: "Widget", status: "unverified", failureReason }],
    })
  );
}

test("shows the rule and specific reason without repeated testing advice", () => {
  const html = renderReason(
    "Needs testing: Missing Link Name: import \"next/link\" could not be resolved. Additional runtime accessibility testing is recommended."
  );
  assert.match(html, /Rule: Missing Link Name/);
  assert.match(html, /Import &quot;next\/link&quot; could not be resolved\./);
  assert.doesNotMatch(html, /Additional runtime accessibility testing is recommended/);
});

test("explains unknown spreads and removes repeated definition guidance", () => {
  const spread = renderReason(
    "Needs testing: Component Prop Passthrough Failure: spread props may contain accessibility attributes. Additional runtime accessibility testing is recommended."
  );
  assert.match(spread, /The contents of the spread are unknown/);

  const definition = renderReason(
    "Static analysis could not confirm that rest props reach a verified native target. No concrete caller-side failure was reported; verify that accessibility attributes reach the intended rendered element with runtime accessibility testing."
  );
  assert.match(definition, /could not confirm that rest props reach a verified native target/);
  assert.doesNotMatch(definition, /No concrete caller-side failure/);
});

test("preserves other reasons and makes a missing reason explicit", () => {
  assert.match(renderReason("A custom reason. Please test carefully."), /A custom reason\. Please test carefully\./);
  assert.match(renderReason(), /Static analysis did not provide a reason\./);
});

test("groups matching displayed reasons across rules in the filter", () => {
  const nodes = [
    { id: "a::One", label: "One", status: "unverified", failureReason: "Needs testing: First rule: spread props may contain accessibility attributes. Additional runtime accessibility testing is recommended." },
    { id: "b::Two", label: "Two", status: "unverified", failureReason: "Needs testing: Second rule: spread props may contain accessibility attributes. Additional runtime accessibility testing is recommended." },
    { id: "c::Three", label: "Three", status: "unverified", failureReason: "Static analysis could not confirm that rest props reach a verified native target. No concrete caller-side failure was reported; verify that accessibility attributes reach the intended rendered element with runtime accessibility testing." },
  ];
  const html = renderToStaticMarkup(React.createElement(NeedsTestingList, { nodes }));
  assert.match(html, /Filter by reason/);
  assert.match(html, /All reasons \(3\)/);
  assert.match(html, /may contain accessibility attributes\. \(2\)<\/option>/);
  assert.match(html, /verified native target\. \(1\)<\/option>/);
  assert.match(html, /Showing 3 of 3 components/);
});

test("exports selected entries with their original data and available call sites", () => {
  const reason = "Static analysis could not confirm that rest props reach a verified native target.";
  const node = {
    id: "component.tsx::Widget",
    label: "Widget (component.tsx)",
    filePath: "component.tsx",
    type: "component",
    status: "unverified",
    failureReason: "Original detailed reason",
  };
  const callSite = {
    id: "edge",
    source: "caller.tsx::Caller",
    target: node.id,
    passedAttributes: ["aria-label"],
    passthroughStatus: "unverified",
    line: 12,
    column: 3,
  };
  const report = createNeedsTestingReport(
    [{ node, explanation: reason }],
    reason,
    [callSite, { id: "other", source: "caller", target: "other" }],
    "2026-01-02T03:04:05.000Z"
  );
  assert.equal(report.reasonFilter, reason);
  assert.equal(report.scanGeneratedAt, "2026-01-02T03:04:05.000Z");
  assert.equal(report.count, 1);
  assert.deepEqual(report.items, [{
    ...node,
    displayedReason: reason,
    rule: null,
    callSites: [callSite],
  }]);
  assert.ok(!Number.isNaN(Date.parse(report.generatedAt)));
});

test("exports unfiltered definition-only entries without inventing call sites", () => {
  const node = { id: "x::Widget", label: "Widget", status: "unverified" };
  const report = createNeedsTestingReport(
    [{ node, explanation: "Check it.", rule: "Example rule" }],
    "",
    []
  );
  assert.equal(report.reasonFilter, null);
  assert.equal(report.scanGeneratedAt, null);
  assert.equal(report.count, 1);
  assert.deepEqual(report.items[0].callSites, []);
  assert.equal(report.items[0].rule, "Example rule");
});

test("shows and exports the trace for an unverified call site", () => {
  const node = { id: "wrapper.tsx::Widget", label: "Widget", status: "unverified" };
  const edge = {
    id: "traced", source: "caller.tsx::Caller", target: node.id, line: 12,
    trace: ["Child (child.tsx): id -> id (unverified)"],
  };
  const html = renderToStaticMarkup(React.createElement(NeedsTestingList, { nodes: [node], edges: [edge] }));
  assert.match(html, /Prop trace from caller\.tsx:12/);
  assert.match(html, /Child \(child\.tsx\): id -&gt; id \(unverified\)/);
  const report = createNeedsTestingReport([{ node, explanation: "Check it." }], "", [edge]);
  assert.deepEqual(report.items[0].callSites[0].trace, edge.trace);
});

test("shows direct usages for a component needing testing", () => {
  const node = { id: "wrapper.tsx::Widget", label: "Widget", status: "unverified" };
  const usages = [{ componentId: node.id, filePath: "page.tsx", line: 8, column: 2 }];
  const html = renderToStaticMarkup(React.createElement(NeedsTestingList, { nodes: [node], usages }));
  assert.match(html, /Used by/);
  assert.match(html, /1 file, 1 direct JSX usage/);
  assert.match(html, /page\.tsx.*8:3/);
});

test("keeps indexed traces and usages with their respective components", () => {
  const nodes = [
    { id: "one", label: "One", status: "unverified" },
    { id: "two", label: "Two", status: "unverified" },
    { id: "empty", label: "Empty", status: "unverified" },
  ];
  const edges = [
    { id: "first", source: "first.tsx::Caller", target: "one", trace: ["First trace"] },
    { id: "second", source: "second.tsx::Caller", target: "two", trace: ["Second trace"] },
    { id: "untraced", source: "hidden.tsx::Caller", target: "one" },
  ];
  const usages = [
    { componentId: "one", filePath: "one-page.tsx", line: 5, column: 0 },
    { componentId: "two", filePath: "two-page.tsx", line: 9, column: 0 },
  ];
  const html = renderToStaticMarkup(React.createElement(NeedsTestingList, { nodes, edges, usages }));
  const [, first, second, empty] = html.split('<li class="testing-list__item">');
  assert.match(first, /one-page\.tsx.*5:1/);
  assert.match(first, /Prop trace from first\.tsx.*First trace/);
  assert.doesNotMatch(first, /two-page\.tsx|Second trace/);
  assert.match(second, /two-page\.tsx.*9:1/);
  assert.match(second, /Prop trace from second\.tsx.*Second trace/);
  assert.doesNotMatch(second, /one-page\.tsx|First trace/);
  assert.doesNotMatch(html, /hidden\.tsx/);
  assert.match(empty, /No resolved usages found/);
});

test("shortens displayed paths and traces without changing exported data", () => {
  const node = {
    id: "C:\\repo\\ui\\src\\Widget.tsx::Widget",
    filePath: "C:\\repo\\ui\\src\\Widget.tsx",
    label: "Widget",
    status: "unverified",
  };
  const edge = {
    id: "trace", source: "C:\\repo\\app\\src\\Page.tsx::Caller", target: node.id,
    trace: ["Child (C:\\repo\\ui\\src\\Child.tsx): uncertain"],
  };
  const html = renderToStaticMarkup(React.createElement(NeedsTestingList, {
    nodes: [node], edges: [edge], packageRoots: ["C:\\repo\\ui", "C:\\repo\\app"],
  }));
  assert.match(html, />src\/Widget\.tsx<\/p>/);
  assert.match(html, /Prop trace from src\/Page\.tsx/);
  assert.match(html, /Child \(src\\Child\.tsx\): uncertain/);
  const report = createNeedsTestingReport([{ node, explanation: "Check it." }], "", [edge]);
  assert.equal(report.items[0].filePath, node.filePath);
  assert.equal(report.items[0].callSites[0].trace[0], edge.trace[0]);
});
