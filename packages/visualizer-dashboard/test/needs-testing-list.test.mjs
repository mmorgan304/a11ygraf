import assert from "node:assert/strict";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NeedsTestingList } from "../src/components/NeedsTestingList.js";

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
