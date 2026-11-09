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

const buttonStyle: React.CSSProperties = {
  padding: "6px 12px",
  fontSize: "12px",
  fontWeight: "bold",
  borderRadius: "4px",
  cursor: "pointer",
};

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
  <div
    style={{
      position: "absolute",
      top: 16,
      left: 16,
      padding: "12px 18px",
      background: "rgba(255, 255, 255, 0.95)",
      borderRadius: "8px",
      boxShadow: "0 4px 12px rgba(0, 0, 0, 0.15)",
      zIndex: 10,
      fontFamily: "sans-serif",
      display: "flex",
      gap: "16px",
      alignItems: "center",
    }}
  >
    <div>
      <h3 style={{ margin: "0 0 4px 0", fontSize: "15px" }}>
        A11y Barrier Inspector
      </h3>
      <span style={{ fontSize: "12px", color: loadError ? "#b91c1c" : "#64748b" }}>
        Showing {nodeCount} Nodes | {edgeCount} Edges ({totalViolations} Violations)
        {totalUnverified > 0 ? ` · ${totalUnverified} Unverified` : ""}
        {hiddenIsolatedNodes > 0
          ? ` · ${hiddenIsolatedNodes} isolated nodes hidden`
          : ""}
        {loadError ? ` — ${loadError}` : ""}
      </span>
    </div>

    <div role="group" aria-label="Graph view" style={{ display: "flex", gap: "4px" }}>
      {(
        [
          ["violations", `Violations (${totalViolations})`],
          ["unverified", `Unresolved (${totalUnverified})`],
          ["all", "All Nodes"],
        ] as const
      ).map(([mode, label]) => {
        const selected = viewMode === mode;
        const color = mode === "violations" ? "#ef4444" : mode === "unverified" ? "#d97706" : "#475569";
        return (
          <button
            key={mode}
            onClick={() => onChangeViewMode(mode)}
            aria-pressed={selected}
            style={{
              ...buttonStyle,
              color: selected ? "#ffffff" : color,
              backgroundColor: selected ? color : "#f8fafc",
              border: `1px solid ${color}`,
            }}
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
        style={{
          ...buttonStyle,
          color: showIsolatedFiles ? "#ffffff" : "#475569",
          backgroundColor: showIsolatedFiles ? "#475569" : "#f1f5f9",
          border: "1px solid #64748b",
        }}
      >
        {showIsolatedFiles ? "Hide Isolated Files" : "Show Isolated Files"}
      </button>
    )}

    <label
      style={{
        ...buttonStyle,
        color: "#ffffff",
        backgroundColor: "#2563eb",
      }}
    >
      📁 Load graph-data.json
      <input
        type="file"
        accept=".json"
        onChange={onFileUpload}
        style={{ display: "none" }}
      />
    </label>
  </div>
);
