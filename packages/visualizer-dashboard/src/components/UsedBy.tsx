/**
 * Displays resolved direct JSX usages of a component, grouped by source file.
 * The scan records source locations rather than confirmed pages or routes;
 * older graphs may not contain usage data at all.
 */
import React from "react";
import type { GraphNodeData, GraphUsageData } from "./graphLayout";
import { displayPath } from "./pathDisplay.js";

interface UsedByProps {
  node: GraphNodeData;
  usages?: GraphUsageData[];
  packageRoots?: string[];
  onClose?: () => void;
  inline?: boolean;
}

/** Shows usage counts and locations, either in the sidebar or a testing entry. */
export function UsedBy({ node, usages, packageRoots, onClose, inline = false }: UsedByProps) {
  // Only sites resolved to this component's ID count, even when names match.
  const files = new Map<string, GraphUsageData[]>();
  for (const usage of usages || []) {
    if (usage.componentId !== node.id) continue;
    const sites = files.get(usage.filePath) || [];
    sites.push(usage);
    files.set(usage.filePath, sites);
  }
  const entries = [...files.entries()].sort(([a], [b]) => a.localeCompare(b));
  const siteCount = entries.reduce((sum, [, sites]) => sum + sites.length, 0);

  // An absent usages array means an older scan; an empty array means no usages.
  // Scan lines are one-based, but displayed columns are converted to one-based.
  return (
    <aside className={`used-by${inline ? " used-by--inline" : ""}`} aria-label={`Usage of ${node.label}`}>
      {onClose && <button type="button" onClick={onClose}>Close</button>}
      <h2>{node.label}</h2>
      <h3>Used by</h3>
      {usages === undefined ? (
        <p>Usage data is unavailable. Run a new scan to collect it.</p>
      ) : (
        <>
          <p>
            {entries.length} {entries.length === 1 ? "file" : "files"},{" "}
            {siteCount} direct JSX {siteCount === 1 ? "usage" : "usages"}
          </p>
          <p>These are resolved source locations, not confirmed pages or routes. Unresolved imports are not counted.</p>
          {entries.length === 0 ? <p>No resolved usages found.</p> : (
            <ul>
              {entries.map(([filePath, sites]) => (
                <li key={filePath}>
                  <span title={filePath}>{displayPath(filePath, packageRoots)}</span>
                  {" — lines "}
                  {sites.sort((a, b) => a.line - b.line || a.column - b.column)
                    .map((site) => `${site.line}:${site.column + 1}`).join(", ")}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </aside>
  );
}
