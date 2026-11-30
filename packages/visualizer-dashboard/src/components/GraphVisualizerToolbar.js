import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
/** Displays scan counts, view controls, loading errors, and the graph upload. */
export const GraphVisualizerToolbar = ({ nodeCount, edgeCount, totalViolations, totalUnverified, hiddenIsolatedNodes, loadError, viewMode, showIsolatedFiles, onChangeViewMode, onToggleIsolatedFiles, onFileUpload, }) => (_jsxs("header", { className: "toolbar", children: [_jsxs("div", { children: [_jsx("h1", { className: "toolbar__title", children: "A11y Barrier Inspector" }), _jsxs("span", { className: loadError ? "toolbar__summary toolbar__summary--error" : "toolbar__summary", children: [viewMode === "unverified"
                            ? `${totalUnverified} component boundaries need runtime testing`
                            : `Showing ${nodeCount} Nodes | ${edgeCount} Edges (${totalViolations} Violations)`, viewMode !== "unverified" && totalUnverified > 0 ? ` · ${totalUnverified} need runtime testing` : "", viewMode !== "unverified" && hiddenIsolatedNodes > 0
                            ? ` · ${hiddenIsolatedNodes} isolated nodes hidden`
                            : "", loadError ? ` — ${loadError}` : ""] })] }), _jsx("div", { role: "group", "aria-label": "Dashboard view", className: "toolbar__views", children: [
                ["violations", `Violations (${totalViolations})`],
                ["unverified", `Needs testing (${totalUnverified})`],
                ["all", "All Nodes"],
            ].map(([mode, label]) => {
                const selected = viewMode === mode;
                return (_jsx("button", { onClick: () => onChangeViewMode(mode), "aria-pressed": selected, className: `toolbar__button toolbar__button--${mode}`, children: label }, mode));
            }) }), viewMode === "all" && (_jsx("button", { onClick: onToggleIsolatedFiles, "aria-pressed": showIsolatedFiles, className: "toolbar__button toolbar__button--all", children: showIsolatedFiles ? "Hide Isolated Files" : "Show Isolated Files" })), _jsxs("label", { className: "toolbar__button toolbar__upload", children: ["\uD83D\uDCC1 Load graph-data.json", _jsx("input", { type: "file", accept: ".json", onChange: onFileUpload, className: "toolbar__file-input" })] })] }));
