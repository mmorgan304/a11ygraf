import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
import { useEffect, useMemo, useState } from "react";
export function createNeedsTestingReport(entries, activeReason, edges, scanGeneratedAt) {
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
function getTestingDetails(reason) {
    if (!reason) {
        return { explanation: "Static analysis did not provide a reason." };
    }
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
export const NeedsTestingList = ({ nodes, edges, scanGeneratedAt, }) => {
    const [selectedReason, setSelectedReason] = useState("");
    const entries = useMemo(() => nodes.map((node) => ({ node, ...getTestingDetails(node.failureReason) })), [nodes]);
    const reasons = useMemo(() => {
        const counts = new Map();
        entries.forEach(({ explanation }) => counts.set(explanation, (counts.get(explanation) || 0) + 1));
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
        setTimeout(() => URL.revokeObjectURL(url), 0);
    };
    return (_jsx("main", { className: "testing-list", children: _jsxs("div", { className: "testing-list__content", children: [_jsx("h2", { className: "testing-list__title", children: "Needs testing" }), _jsx("p", { className: "testing-list__introduction", children: "Static analysis could not verify these component boundaries. They are not confirmed violations; check the rendered accessibility behavior." }), nodes.length === 0 ? (_jsx("p", { children: "No component boundaries currently need testing." })) : (_jsxs(_Fragment, { children: [_jsxs("div", { className: "testing-list__filter", children: [_jsx("label", { htmlFor: "testing-reason", className: "testing-list__filter-label", children: "Filter by reason" }), _jsxs("select", { id: "testing-reason", value: activeReason, onChange: (event) => setSelectedReason(event.target.value), className: "testing-list__select", children: [_jsxs("option", { value: "", children: ["All reasons (", entries.length, ")"] }), reasons.map(([reason, count]) => (_jsxs("option", { value: reason, children: [reason, " (", count, ")"] }, reason)))] }), _jsxs("p", { "aria-live": "polite", className: "testing-list__count", children: ["Showing ", visibleEntries.length, " of ", entries.length, " components"] }), _jsx("button", { type: "button", className: "testing-list__export", onClick: exportReport, disabled: visibleEntries.length === 0, children: "Export displayed items as JSON" })] }), _jsx("ul", { className: "testing-list__items", children: visibleEntries.map(({ node, rule, explanation }) => (_jsxs("li", { className: "testing-list__item", children: [_jsx("h3", { className: "testing-list__item-title", children: node.label }), _jsx("p", { className: "testing-list__path", children: node.filePath || node.id.split("::")[0] }), rule && (_jsxs("p", { className: "testing-list__rule", children: ["Rule: ", rule] })), _jsx("p", { className: "testing-list__reason", children: explanation }), (edges || []).filter((edge) => edge.target === node.id && edge.trace?.length).map((edge) => (_jsxs("details", { children: [_jsxs("summary", { children: ["Prop trace from ", edge.source.split("::")[0], edge.line ? `:${edge.line}` : ""] }), _jsx("ol", { children: edge.trace?.map((step, index) => _jsx("li", { children: step }, `${index}-${step}`)) })] }, edge.id)))] }, node.id))) })] }))] }) }));
};
