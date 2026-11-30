/**
 * Presents unverified boundaries for manual testing. Reasons and source paths
 * are formatted for display, while exported reports retain the original graph
 * data and recorded call sites.
 */
import React, { useEffect, useMemo, useState } from "react";
import type { GraphEdgeData, GraphNodeData, GraphUsageData } from "./graphLayout";
import { UsedBy } from "./UsedBy.js";
import { displayPath, displayPathsInText } from "./pathDisplay.js";

interface NeedsTestingListProps {
  nodes: GraphNodeData[];
  edges?: GraphEdgeData[];
  usages?: GraphUsageData[];
  packageRoots?: string[];
  scanGeneratedAt?: string;
}

interface TestingEntry {
  node: GraphNodeData;
  rule?: string;
  explanation: string;
}

/** Builds the downloadable report from the selected entries and their incoming call sites. */
export function createNeedsTestingReport(
  entries: TestingEntry[],
  activeReason: string,
  edges: GraphEdgeData[],
  scanGeneratedAt?: string
) {
  // Containment edges are visual grouping links, not recorded call sites.
  const callSites = new Map<string, GraphEdgeData[]>();
  edges.forEach((edge) => {
    if (edge.relation === "containment") return;
    const sites = callSites.get(edge.target) || [];
    sites.push(edge);
    callSites.set(edge.target, sites);
  });

  return {
    version: "1.0",
    generatedAt: new Date().toISOString(),
    scanGeneratedAt: scanGeneratedAt ?? null,
    reasonFilter: activeReason || null,
    count: entries.length,
    items: entries.map(({ node, rule, explanation }) => ({
      ...node,
      displayedReason: explanation,
      rule: rule ?? null,
      callSites: callSites.get(node.id) || [],
    })),
  };
}

/** Extracts a rule and concise explanation from the analyzer's recorded reason. */
function getTestingDetails(reason?: string): { rule?: string; explanation: string } {
  if (!reason) {
    return { explanation: "Static analysis did not provide a reason." };
  }

  // Remove repeated testing advice from the display without changing stored data.
  let explanation = reason
    .replace(/ Additional runtime accessibility testing is recommended\.$/, "")
    .replace(
      / No concrete caller-side failure was reported; verify that accessibility attributes reach the intended rendered element with runtime accessibility testing\.$/,
      ""
    );
  let rule: string | undefined;
  if (explanation.startsWith("Needs testing: ")) {
    explanation = explanation.slice("Needs testing: ".length);
    const separator = explanation.indexOf(": ");
    if (separator !== -1) {
      rule = explanation.slice(0, separator);
      explanation = explanation.slice(separator + 2);
    }
  }

  if (explanation === "spread props may contain accessibility attributes.") {
    explanation = "The contents of the spread are unknown; it may contain accessibility attributes.";
  } else {
    explanation = explanation.charAt(0).toUpperCase() + explanation.slice(1);
  }
  return { rule, explanation };
}

/** Renders unverified boundaries with filtering, usage details, traces, and export. */
export const NeedsTestingList: React.FC<NeedsTestingListProps> = ({
  nodes,
  edges,
  usages,
  packageRoots,
  scanGeneratedAt,
}) => {
  const [selectedReason, setSelectedReason] = useState("");
  const entries = useMemo(
    () => nodes.map((node) => ({ node, ...getTestingDetails(node.failureReason) })),
    [nodes]
  );
  const reasons = useMemo(() => {
    const counts = new Map<string, number>();
    entries.forEach(({ explanation }) =>
      counts.set(explanation, (counts.get(explanation) || 0) + 1)
    );
    return [...counts.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [entries]);

  // Index once per scan instead of searching every edge and usage for every item.
  const tracesByTarget = useMemo(() => {
    const result = new Map<string, GraphEdgeData[]>();
    for (const edge of edges || []) {
      if (!edge.trace?.length) continue;
      const traces = result.get(edge.target) || [];
      traces.push(edge);
      result.set(edge.target, traces);
    }
    return result;
  }, [edges]);
  const usagesByComponent = useMemo(() => {
    if (usages === undefined) return undefined;
    const result = new Map<string, GraphUsageData[]>();
    for (const usage of usages) {
      const sites = result.get(usage.componentId) || [];
      sites.push(usage);
      result.set(usage.componentId, sites);
    }
    return result;
  }, [usages]);

  // A new scan may have different reasons, so reset the previous selection.
  useEffect(() => {
    setSelectedReason("");
  }, [nodes]);

  const activeReason = reasons.some(([reason]) => reason === selectedReason)
    ? selectedReason
    : "";
  const visibleEntries = activeReason
    ? entries.filter(({ explanation }) => explanation === activeReason)
    : entries;

  /** Downloads the currently displayed entries as a JSON report. */
  const exportReport = () => {
    const report = createNeedsTestingReport(
      visibleEntries,
      activeReason,
      edges || [],
      scanGeneratedAt
    );
    const blob = new Blob([JSON.stringify(report, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "a11ygraf-needs-testing.json";
    document.body.appendChild(link);
    link.click();
    link.remove();
    // Let the browser start the download before releasing the temporary URL.
    setTimeout(() => URL.revokeObjectURL(url), 0);
  };

  return (
    <main className="testing-list">
      <div className="testing-list__content">
        <h2 className="testing-list__title">Needs testing</h2>
        <p className="testing-list__introduction">
          Static analysis could not verify these component boundaries. They are
          not confirmed violations; check the rendered accessibility behavior.
        </p>
        {nodes.length === 0 ? (
          <p>No component boundaries currently need testing.</p>
        ) : (
          <>
            <div className="testing-list__filter">
              <label htmlFor="testing-reason" className="testing-list__filter-label">
                Filter by reason
              </label>
              <select
                id="testing-reason"
                value={activeReason}
                onChange={(event) => setSelectedReason(event.target.value)}
                className="testing-list__select"
              >
                <option value="">All reasons ({entries.length})</option>
                {reasons.map(([reason, count]) => (
                  <option key={reason} value={reason}>{displayPathsInText(reason, packageRoots)} ({count})</option>
                ))}
              </select>
              <p aria-live="polite" className="testing-list__count">
                Showing {visibleEntries.length} of {entries.length} components
              </p>
              <button
                type="button"
                className="testing-list__export"
                onClick={exportReport}
                disabled={visibleEntries.length === 0}
              >
                Export displayed items as JSON
              </button>
            </div>
            <ul className="testing-list__items">
              {visibleEntries.map(({ node, rule, explanation }) => (
                <li key={node.id} className="testing-list__item">
                  <h3 className="testing-list__item-title">{node.label}</h3>
                  <p className="testing-list__path" title={node.filePath || node.id.split("::")[0]}>
                    {displayPath(node.filePath || node.id.split("::")[0], packageRoots)}
                  </p>
                  {rule && (
                    <p className="testing-list__rule">
                      Rule: {rule}
                    </p>
                  )}
                  <p className="testing-list__reason">
                    {displayPathsInText(explanation, packageRoots)}
                  </p>
                  <details>
                    <summary>Used by</summary>
                    <UsedBy
                      node={node}
                      usages={usagesByComponent ? usagesByComponent.get(node.id) || [] : undefined}
                      packageRoots={packageRoots}
                      inline
                    />
                  </details>
                  {(tracesByTarget.get(node.id) || []).map((edge) => (
                    <details key={edge.id}>
                      <summary>Prop trace from {displayPath(edge.source.split("::")[0], packageRoots)}{edge.line ? `:${edge.line}` : ""}</summary>
                      <ol>
                        {edge.trace?.map((step, index) => <li key={`${index}-${step}`}>{displayPathsInText(step, packageRoots)}</li>)}
                      </ol>
                    </details>
                  ))}
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </main>
  );
};
