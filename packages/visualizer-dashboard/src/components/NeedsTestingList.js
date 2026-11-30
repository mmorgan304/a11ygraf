import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
/**
 * Presents unverified boundaries for manual testing. Reasons and source paths
 * are formatted for display, while exported reports retain the original graph
 * data and recorded call sites.
 */
import { useEffect, useMemo, useState } from "react";
import { UsedBy } from "./UsedBy.js";
import { displayPath, displayPathsInText } from "./pathDisplay.js";
/** Builds the downloadable report from the selected entries and their incoming call sites. */
export function createNeedsTestingReport(entries, activeReason, edges, scanGeneratedAt) {
    // Containment edges are visual grouping links, not recorded call sites.
    const callSites = new Map();
    edges.forEach((edge) => {
        if (edge.relation === "containment")
            return;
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
function getTestingDetails(reason) {
    if (!reason) {
        return { explanation: "Static analysis did not provide a reason." };
    }
    // Remove repeated testing advice from the display without changing stored data.
    let explanation = reason
        .replace(/ Additional runtime accessibility testing is recommended\.$/, "")
        .replace(/ No concrete caller-side failure was reported; verify that accessibility attributes reach the intended rendered element with runtime accessibility testing\.$/, "");
    let rule;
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
    }
    else {
        explanation = explanation.charAt(0).toUpperCase() + explanation.slice(1);
    }
    return { rule, explanation };
}
/** Renders unverified boundaries with filtering, usage details, traces, and export. */
export const NeedsTestingList = ({ nodes, edges, usages, packageRoots, scanGeneratedAt, }) => {
    const [selectedReason, setSelectedReason] = useState("");
    const entries = useMemo(() => nodes.map((node) => ({ node, ...getTestingDetails(node.failureReason) })), [nodes]);
    const reasons = useMemo(() => {
        const counts = new Map();
        entries.forEach(({ explanation }) => counts.set(explanation, (counts.get(explanation) || 0) + 1));
        return [...counts.entries()].sort(([a], [b]) => a.localeCompare(b));
    }, [entries]);
    // Index once per scan instead of searching every edge and usage for every item.
    const tracesByTarget = useMemo(() => {
        const result = new Map();
        for (const edge of edges || []) {
            if (!edge.trace?.length)
                continue;
            const traces = result.get(edge.target) || [];
            traces.push(edge);
            result.set(edge.target, traces);
        }
        return result;
    }, [edges]);
    const usagesByComponent = useMemo(() => {
        if (usages === undefined)
            return undefined;
        const result = new Map();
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
        const report = createNeedsTestingReport(visibleEntries, activeReason, edges || [], scanGeneratedAt);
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
    return (_jsx("main", { className: "testing-list", children: _jsxs("div", { className: "testing-list__content", children: [_jsx("h2", { className: "testing-list__title", children: "Needs testing" }), _jsx("p", { className: "testing-list__introduction", children: "Static analysis could not verify these component boundaries. They are not confirmed violations; check the rendered accessibility behavior." }), nodes.length === 0 ? (_jsx("p", { children: "No component boundaries currently need testing." })) : (_jsxs(_Fragment, { children: [_jsxs("div", { className: "testing-list__filter", children: [_jsx("label", { htmlFor: "testing-reason", className: "testing-list__filter-label", children: "Filter by reason" }), _jsxs("select", { id: "testing-reason", value: activeReason, onChange: (event) => setSelectedReason(event.target.value), className: "testing-list__select", children: [_jsxs("option", { value: "", children: ["All reasons (", entries.length, ")"] }), reasons.map(([reason, count]) => (_jsxs("option", { value: reason, children: [displayPathsInText(reason, packageRoots), " (", count, ")"] }, reason)))] }), _jsxs("p", { "aria-live": "polite", className: "testing-list__count", children: ["Showing ", visibleEntries.length, " of ", entries.length, " components"] }), _jsx("button", { type: "button", className: "testing-list__export", onClick: exportReport, disabled: visibleEntries.length === 0, children: "Export displayed items as JSON" })] }), _jsx("ul", { className: "testing-list__items", children: visibleEntries.map(({ node, rule, explanation }) => (_jsxs("li", { className: "testing-list__item", children: [_jsx("h3", { className: "testing-list__item-title", children: node.label }), _jsx("p", { className: "testing-list__path", title: node.filePath || node.id.split("::")[0], children: displayPath(node.filePath || node.id.split("::")[0], packageRoots) }), rule && (_jsxs("p", { className: "testing-list__rule", children: ["Rule: ", rule] })), _jsx("p", { className: "testing-list__reason", children: displayPathsInText(explanation, packageRoots) }), _jsxs("details", { children: [_jsx("summary", { children: "Used by" }), _jsx(UsedBy, { node: node, usages: usagesByComponent ? usagesByComponent.get(node.id) || [] : undefined, packageRoots: packageRoots, inline: true })] }), (tracesByTarget.get(node.id) || []).map((edge) => (_jsxs("details", { children: [_jsxs("summary", { children: ["Prop trace from ", displayPath(edge.source.split("::")[0], packageRoots), edge.line ? `:${edge.line}` : ""] }), _jsx("ol", { children: edge.trace?.map((step, index) => _jsx("li", { children: displayPathsInText(step, packageRoots) }, `${index}-${step}`)) })] }, edge.id)))] }, node.id))) })] }))] }) }));
};
