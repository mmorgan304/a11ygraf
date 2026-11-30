import assert from "node:assert/strict";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { UsedBy } from "../src/components/UsedBy.js";

test("groups resolved usages by file without calling them confirmed pages", () => {
  const node = { id: "ui.tsx::Toggle", label: "Toggle", status: "violation" };
  const usages = [
    { componentId: node.id, filePath: "one.tsx", line: 12, column: 0 },
    { componentId: node.id, filePath: "one.tsx", line: 20, column: 3 },
    { componentId: node.id, filePath: "two.tsx", line: 5, column: 1 },
    { componentId: "other", filePath: "other.tsx", line: 1, column: 0 },
  ];
  const html = renderToStaticMarkup(React.createElement(UsedBy, { node, usages, onClose() {} }));
  assert.match(html, /2 files, 3 direct JSX usages/);
  assert.match(html, /one\.tsx.*12:1, 20:4/);
  assert.match(html, /two\.tsx.*5:2/);
  assert.doesNotMatch(html, /other\.tsx/);
  assert.match(html, /not confirmed pages or routes/);
});

test("distinguishes older graphs without usage data from graphs with no usages", () => {
  const node = { id: "ui.tsx::Toggle", label: "Toggle", status: "violation" };
  const old = renderToStaticMarkup(React.createElement(UsedBy, { node, onClose() {} }));
  const empty = renderToStaticMarkup(React.createElement(UsedBy, { node, usages: [], onClose() {} }));
  assert.match(old, /Usage data is unavailable/);
  assert.match(empty, /No resolved usages found/);
});

test("displays usage paths relative to their respective package roots", () => {
  const node = { id: "ui::Toggle", label: "Toggle", status: "violation" };
  const usages = [
    { componentId: node.id, filePath: "C:\\repo\\packages\\ui\\components\\Toggle.tsx", line: 12, column: 0 },
    { componentId: node.id, filePath: "C:\\repo\\apps\\web\\modules\\Page.tsx", line: 5, column: 1 },
  ];
  const html = renderToStaticMarkup(React.createElement(UsedBy, {
    node, usages, packageRoots: ["C:\\repo", "C:\\repo\\packages\\ui", "C:\\repo\\apps\\web"],
  }));
  assert.match(html, />components\/Toggle\.tsx<\/span>/);
  assert.match(html, />modules\/Page\.tsx<\/span>/);
  assert.match(html, /title="C:\\repo\\packages\\ui\\components\\Toggle\.tsx"/);
});
