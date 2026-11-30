import React from "react";

interface GraphVisualizerToolbarProps {
  nodeCount: number;
  edgeCount: number;
  totalViolations: number;
  totalUnverified: number;
  hiddenIsolatedNodes: number;
  loadError: string | null;
  viewMode: "all" | "violations" | "unverified";
  showIsolatedFiles: boolean;
  onChangeViewMode: (mode: "all" | "violations" | "unverified") => void;
  onToggleIsolatedFiles: () => void;
  onFileUpload: (event: React.ChangeEvent<HTMLInputElement>) => void;
}

/** Displays scan counts, view controls, loading errors, and the graph upload. */
export const GraphVisualizerToolbar: React.FC<GraphVisualizerToolbarProps> = ({
  nodeCount,
  edgeCount,
  totalViolations,
  totalUnverified,
  hiddenIsolatedNodes,
  loadError,
  viewMode,
  showIsolatedFiles,
  onChangeViewMode,
  onToggleIsolatedFiles,
  onFileUpload,
}) => (
  <header className="toolbar">
    <div>
      <h1 className="toolbar__title">
        A11y Barrier Inspector
      </h1>
      <span className={loadError ? "toolbar__summary toolbar__summary--error" : "toolbar__summary"}>
        {viewMode === "unverified"
          ? `${totalUnverified} component boundaries need runtime testing`
          : `Showing ${nodeCount} Nodes | ${edgeCount} Edges (${totalViolations} Violations)`}
        {viewMode !== "unverified" && totalUnverified > 0 ? ` · ${totalUnverified} need runtime testing` : ""}
        {viewMode !== "unverified" && hiddenIsolatedNodes > 0
          ? ` · ${hiddenIsolatedNodes} isolated nodes hidden`
          : ""}
        {loadError ? ` — ${loadError}` : ""}
      </span>
    </div>

    <div role="group" aria-label="Dashboard view" className="toolbar__views">
      {(
        [
          ["violations", `Violations (${totalViolations})`],
          ["unverified", `Needs testing (${totalUnverified})`],
          ["all", "All Nodes"],
        ] as const
      ).map(([mode, label]) => {
        const selected = viewMode === mode;
        return (
          <button
            key={mode}
            onClick={() => onChangeViewMode(mode)}
            aria-pressed={selected}
            className={`toolbar__button toolbar__button--${mode}`}
          >
            {label}
          </button>
        );
      })}
    </div>

    {viewMode === "all" && (
      <button
        onClick={onToggleIsolatedFiles}
        aria-pressed={showIsolatedFiles}
        className="toolbar__button toolbar__button--all"
      >
        {showIsolatedFiles ? "Hide Isolated Files" : "Show Isolated Files"}
      </button>
    )}

    <label className="toolbar__button toolbar__upload">
      📁 Load graph-data.json
      <input
        type="file"
        accept=".json"
        onChange={onFileUpload}
        className="toolbar__file-input"
      />
    </label>
  </header>
);
