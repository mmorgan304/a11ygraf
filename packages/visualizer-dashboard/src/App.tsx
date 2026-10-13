import React, { useEffect, useState } from "react";
import {
  ReactFlow,
  Background,
  Controls,
  Node,
  Edge,
  useNodesState,
  useEdgesState,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";

interface RawNode {
  id: string;
  label: string;
  type: string;
  filePath: string;
  status: "neutral" | "pass" | "violation";
  failureReason?: string;
}

interface RawEdge {
  id: string;
  source: string;
  target: string;
  passedAttributes: string[];
  passthroughStatus: "forwarded" | "swallowed";
}

export default function App() {
  const [nodes, setNodes, onNodesChange] = useNodesState<Node>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch("/graph-data.json")
      .then((res) => {
        if (!res.ok) throw new Error("graph-data.json not found in public folder");
        return res.json();
      })
      .then((data) => {
        // Layout nodes in a grid or stack
        const formattedNodes: Node[] = (data.nodes || []).map(
          (n: RawNode, index: number) => ({
            id: n.id,
            data: {
              label: (
                <div style={{ padding: 8 }}>
                  <strong>{n.label}</strong>
                  {n.failureReason && (
                    <div style={{ color: "red", fontSize: 11 }}>
                      {n.failureReason}
                    </div>
                  )}
                </div>
              ),
            },
            position: { x: (index % 4) * 250 + 50, y: Math.floor(index / 4) * 150 + 50 },
            style: {
              border:
                n.status === "violation"
                  ? "2px solid #ef4444"
                  : n.status === "pass"
                  ? "2px solid #22c55e"
                  : "1px solid #94a3b8",
              borderRadius: 8,
              background: "#ffffff",
            },
          })
        );

        const formattedEdges: Edge[] = (data.edges || []).map((e: RawEdge) => ({
          id: e.id,
          source: e.source,
          target: e.target,
          label: e.passedAttributes.join(", "),
          animated: e.passthroughStatus === "swallowed",
          style: {
            stroke: e.passthroughStatus === "swallowed" ? "#ef4444" : "#22c55e",
            strokeWidth: 2,
          },
        }));

        setNodes(formattedNodes);
        setEdges(formattedEdges);
        setLoading(false);
      })
      .catch((err) => {
        setError(err.message);
        setLoading(false);
      });
  }, []);

  if (loading) return <div style={{ padding: 20 }}>Loading a11ygraf graph data...</div>;
  if (error) return <div style={{ padding: 20, color: "red" }}>Error: {error}</div>;

  return (
    <div style={{ width: "100vw", height: "100vh" }}>
      <ReactFlow
        nodes={nodes}
        edges={edges}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        fitView
      >
        <Background />
        <Controls />
      </ReactFlow>
    </div>
  );
}