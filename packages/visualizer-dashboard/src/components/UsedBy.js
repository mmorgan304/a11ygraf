import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
import { displayPath } from "./pathDisplay.js";
/** Shows usage counts and locations, either in the sidebar or a testing entry. */
export function UsedBy({ node, usages, packageRoots, onClose, inline = false }) {
    // Only sites resolved to this component's ID count, even when names match.
    const files = new Map();
    for (const usage of usages || []) {
        if (usage.componentId !== node.id)
            continue;
        const sites = files.get(usage.filePath) || [];
        sites.push(usage);
        files.set(usage.filePath, sites);
    }
    const entries = [...files.entries()].sort(([a], [b]) => a.localeCompare(b));
    const siteCount = entries.reduce((sum, [, sites]) => sum + sites.length, 0);
    // An absent usages array means an older scan; an empty array means no usages.
    // Scan lines are one-based, but displayed columns are converted to one-based.
    return (_jsxs("aside", { className: `used-by${inline ? " used-by--inline" : ""}`, "aria-label": `Usage of ${node.label}`, children: [onClose && _jsx("button", { type: "button", onClick: onClose, children: "Close" }), _jsx("h2", { children: node.label }), _jsx("h3", { children: "Used by" }), usages === undefined ? (_jsx("p", { children: "Usage data is unavailable. Run a new scan to collect it." })) : (_jsxs(_Fragment, { children: [_jsxs("p", { children: [entries.length, " ", entries.length === 1 ? "file" : "files", ",", " ", siteCount, " direct JSX ", siteCount === 1 ? "usage" : "usages"] }), _jsx("p", { children: "These are resolved source locations, not confirmed pages or routes. Unresolved imports are not counted." }), entries.length === 0 ? _jsx("p", { children: "No resolved usages found." }) : (_jsx("ul", { children: entries.map(([filePath, sites]) => (_jsxs("li", { children: [_jsx("span", { title: filePath, children: displayPath(filePath, packageRoots) }), " — lines ", sites.sort((a, b) => a.line - b.line || a.column - b.column)
                                    .map((site) => `${site.line}:${site.column + 1}`).join(", ")] }, filePath))) }))] }))] }));
}
