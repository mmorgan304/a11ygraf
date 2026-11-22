import React, { useEffect, useMemo, useState } from "react";
import type { GraphNodeData } from "./graphLayout";

interface NeedsTestingListProps {
  nodes: GraphNodeData[];
}

function getTestingDetails(reason?: string): { rule?: string; explanation: string } {
  if (!reason) {
    return { explanation: "Static analysis did not provide a reason." };
  }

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

export const NeedsTestingList: React.FC<NeedsTestingListProps> = ({ nodes }) => {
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

  useEffect(() => {
    setSelectedReason("");
  }, [nodes]);

  const activeReason = reasons.some(([reason]) => reason === selectedReason)
    ? selectedReason
    : "";
  const visibleEntries = activeReason
    ? entries.filter(({ explanation }) => explanation === activeReason)
    : entries;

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
                  <option key={reason} value={reason}>{reason} ({count})</option>
                ))}
              </select>
              <p aria-live="polite" className="testing-list__count">
                Showing {visibleEntries.length} of {entries.length} components
              </p>
            </div>
            <ul className="testing-list__items">
              {visibleEntries.map(({ node, rule, explanation }) => (
                <li key={node.id} className="testing-list__item">
                  <h3 className="testing-list__item-title">{node.label}</h3>
                  <p className="testing-list__path">
                    {node.filePath || node.id.split("::")[0]}
                  </p>
                  {rule && (
                    <p className="testing-list__rule">
                      Rule: {rule}
                    </p>
                  )}
                  <p className="testing-list__reason">
                    {explanation}
                  </p>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </main>
  );
};
