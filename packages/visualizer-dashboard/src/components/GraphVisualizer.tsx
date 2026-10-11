import React, { useState, useMemo } from "react";
import { ReactFlow, Background, Controls, MiniMap, MarkerType } from "@xyflow/react";
import type { Node, Edge } from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import defaultGraphData from "../assets/graph-data.json";

export const GraphVisualizer: React.FC = () => {
  const [graphData, setGraphData] = useState<any>(defaultGraphData);

  // File Loader for Live Demos
  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const parsed = JSON.parse(event.target?.result as string);
        setGraphData(parsed);
      } catch (err) {
        alert("Invalid graph-data.json file.");
      }
    };
    reader.readAsText(file);
  };

  const { nodes, edges } = useMemo(() => {
    const rawNodes = graphData.nodes || [];
    const rawEdges = graphData.edges || [];

    const flowNodes: Node[] = rawNodes.map((n: any, index: number) => ({
      id: n.id,
      type: "default",
      position: {
        x: (index % 3) * 320 + 80,
        y: Math.floor(index / 3) * 200 + 80,
      },
      data: {
        label: `${n.label}\nStatus: ${n.status.toUpperCase()}`,
      },
      style: {
        background: n.status === "pass" ? "#f0fdf4" : n.status === "violation" ? "#fef2f2" : "#f8fafc",
        border: `2px solid ${n.status === "pass" ? "#22c55e" : n.status === "violation" ? "#ef4444" : "#64748b"}`,
        borderRadius: "8px",
        padding: "10px",
        fontSize: "12px",
      },
    }));

    const flowEdges: Edge[] = rawEdges.map((e: any) => ({
      id: e.id,
      source: e.source,
      target: e.target,
      animated: e.passthroughStatus === "swallowed",
      label: e.passedAttributes.length > 0 ? `[${e.passedAttributes.join(", ")}]` : "",
      style: {
        stroke: e.passthroughStatus === "swallowed" ? "#ef4444" : "#22c55e",
        strokeWidth: 2,
      },
      markerEnd: {
        type: MarkerType.ArrowClosed,
        color: e.passthroughStatus === "swallowed" ? "#ef4444" : "#22c55e",
      },
    }));

    return { nodes: flowNodes, edges: flowEdges };
  }, [graphData]);

  return (
    <div style={{ position: "absolute", inset: 0 }}>
      {/* Top Floating Control Toolbar */}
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
          <h3 style={{ margin: "0 0 4px 0", fontSize: "15px" }}>A11y Barrier Inspector</h3>
          <span style={{ fontSize: "12px", color: "#64748b" }}>
            Loaded Nodes: {nodes.length} | Edges: {edges.length}
          </span>
        </div>

        {/* Load External graph-data.json */}
        <label
          style={{
            padding: "6px 12px",
            fontSize: "12px",
            fontWeight: "bold",
            color: "#ffffff",
            backgroundColor: "#2563eb",
            borderRadius: "4px",
            cursor: "pointer",
          }}
        >
          📁 Load graph-data.json
          <input type="file" accept=".json" onChange={handleFileUpload} style={{ display: "none" }} />
        </label>
      </div>

      <ReactFlow nodes={nodes} edges={edges} fitView fitViewOptions={{ padding: 0.3 }}>
        <Background color="#cbd5e1" gap={16} />
        <Controls />
        <MiniMap />
      </ReactFlow>
    </div>
  );
};