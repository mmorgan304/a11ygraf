import assert from "node:assert/strict";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { GraphVisualizerToolbar } from "../src/components/GraphVisualizerToolbar.js";

test("provides the application heading in each dashboard view", () => {
  for (const viewMode of ["all", "violations", "unverified"]) {
    const html = renderToStaticMarkup(
      React.createElement(GraphVisualizerToolbar, {
        nodeCount: 0,
        edgeCount: 0,
        totalViolations: 0,
        totalUnverified: 0,
        hiddenIsolatedNodes: 0,
        loadError: null,
        viewMode,
        showIsolatedFiles: false,
        onChangeViewMode: () => {},
        onToggleIsolatedFiles: () => {},
        onFileUpload: () => {},
      })
    );
    assert.match(html, /<h1[^>]*>A11y Barrier Inspector<\/h1>/);
  }
});
