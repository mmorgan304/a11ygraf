import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Background,
  Controls,
  MiniMap,
  ReactFlow,
  useNodesState,
} from "@xyflow/react";
import type { Node } from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { GraphVisualizerToolbar } from "./GraphVisualizerToolbar";
import { NeedsTestingList } from "./NeedsTestingList";
import { createGraphView } from "./graphLayout";
import type { GraphData } from "./graphLayout";

type Position = Node["position"];

export const GraphVisualizer: React.FC = () => {
  const [graphData, setGraphData] = useState<GraphData>({ nodes: [], edges: [] });
  const [viewMode, setViewMode] = useState<"all" | "violations" | "unverified">("violations");
  const [showIsolatedFiles, setShowIsolatedFiles] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [flowNodes, setFlowNodes, onNodesChange] = useNodesState<Node>([]);
  const [flowNodesMode, setFlowNodesMode] = useState(viewMode);
  const [expandedFiles, setExpandedFiles] = useState<Set<string>>(new Set());
  const [clusterOffsets, setClusterOffsets] = useState(
    new Map<string, Position>()
  );
  const nodePositions = useRef(new Map<string, Position>());
  const clusterDragStart = useRef<{
    id: string;
    filePath: string;
    position: Position;
  } | null>(null);

  useEffect(() => {
    fetch("/graph-data.json")
      .then((response) => {
        if (!response.ok) {
          throw new Error("graph-data.json not found in public folder");
        }
        return response.json() as Promise<GraphData>;
      })
      .then(setGraphData)
      .catch((error: Error) => setLoadError(error.message));
  }, []);

  const handleFileUpload = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (loadEvent) => {
      try {
        const parsed = JSON.parse(loadEvent.target?.result as string) as GraphData;
        nodePositions.current.clear();
        setClusterOffsets(new Map());
        setGraphData(parsed);
        setLoadError(null);
      } catch {
        alert("Invalid graph-data.json file.");
      }
    };
    reader.readAsText(file);
  };

  const needsTesting = useMemo(
    () =>
      (graphData.nodes || [])
        .filter((node) => node.status === "unverified")
        .sort((a, b) => a.label.localeCompare(b.label) || a.id.localeCompare(b.id)),
    [graphData]
  );

  const graphView = useMemo(
    () => {
      if (viewMode === "unverified") {
        return {
          nodes: [],
          edges: [],
          totalViolations: (graphData.nodes || []).filter(
            (node) => node.status === "violation"
          ).length,
          totalUnverified: needsTesting.length,
          hiddenIsolatedNodes: 0,
        };
      }
      return createGraphView(graphData, {
        mode: viewMode,
        showIsolatedFiles,
        expandedFiles,
        clusterOffsets,
      });
    },
    [
      graphData,
      needsTesting,
      viewMode,
      showIsolatedFiles,
      expandedFiles,
      clusterOffsets,
    ]
  );

  const handleNodeClick = (_: React.MouseEvent, node: Node) => {
    const filePath = node.data.clusterKey;
    if (typeof filePath !== "string" || viewMode !== "all") return;

    setExpandedFiles((current) => {
      const next = new Set(current);
      if (next.has(filePath)) next.delete(filePath);
      else next.add(filePath);
      return next;
    });
  };

  const handleNodeDragStart = (_: MouseEvent | TouchEvent, node: Node) => {
    const filePath = node.data.clusterKey;
    if (typeof filePath !== "string" || viewMode !== "all") {
      clusterDragStart.current = null;
      return;
    }

    clusterDragStart.current = {
      id: node.id,
      filePath,
      position: node.position,
    };
  };

  const handleNodeDragStop = (_: MouseEvent | TouchEvent, node: Node) => {
    const dragStart = clusterDragStart.current;
    clusterDragStart.current = null;
    if (!dragStart || dragStart.id !== node.id) {
      nodePositions.current.set(`${viewMode}:${node.id}`, node.position);
      return;
    }

    const delta = {
      x: node.position.x - dragStart.position.x,
      y: node.position.y - dragStart.position.y,
    };
    if (delta.x === 0 && delta.y === 0) return;

    setClusterOffsets((current) => {
      const next = new Map(current);
      const previous = next.get(dragStart.filePath) || { x: 0, y: 0 };
      next.set(dragStart.filePath, {
        x: previous.x + delta.x,
        y: previous.y + delta.y,
      });
      return next;
    });

    const memberIds = new Set(
      (graphData.nodes || [])
        .filter((member) => {
          const memberFile =
            member.filePath || member.id.split("::")[0] || member.id;
          return memberFile === dragStart.filePath;
        })
        .map((member) => member.id)
    );
    memberIds.forEach((id) => {
      const position = nodePositions.current.get(`all:${id}`);
      if (position) {
        nodePositions.current.set(`all:${id}`, {
          x: position.x + delta.x,
          y: position.y + delta.y,
        });
      }
    });

    setFlowNodes((current) =>
      current.map((member) =>
        memberIds.has(member.id)
          ? {
              ...member,
              position: {
                x: member.position.x + delta.x,
                y: member.position.y + delta.y,
              },
            }
          : member
      )
    );
  };

  useEffect(() => {
    setFlowNodes(
      graphView.nodes.map((node) => ({
        ...node,
        position:
          nodePositions.current.get(`${viewMode}:${node.id}`) ||
          node.position,
      }))
    );
    setFlowNodesMode(viewMode);
  }, [graphView.nodes, setFlowNodes, viewMode]);

  return (
    <div className="dashboard">
      <GraphVisualizerToolbar
        nodeCount={graphView.nodes.length}
        edgeCount={graphView.edges.length}
        totalViolations={graphView.totalViolations}
        totalUnverified={graphView.totalUnverified}
        hiddenIsolatedNodes={graphView.hiddenIsolatedNodes}
        loadError={loadError}
        viewMode={viewMode}
        showIsolatedFiles={showIsolatedFiles}
        onChangeViewMode={setViewMode}
        onToggleIsolatedFiles={() =>
          setShowIsolatedFiles((current) => !current)
        }
        onFileUpload={handleFileUpload}
      />

      {viewMode === "unverified" ? (
        <NeedsTestingList
          nodes={needsTesting}
          edges={graphData.edges}
          scanGeneratedAt={graphData.generatedAt}
        />
      ) : (
        <main className="dashboard__graph">
          {flowNodesMode === viewMode && (
            <ReactFlow
              nodes={flowNodes}
              edges={graphView.edges}
              onNodesChange={onNodesChange}
              onNodeClick={handleNodeClick}
              onNodeDragStart={handleNodeDragStart}
              onNodeDragStop={handleNodeDragStop}
              fitView
              fitViewOptions={{ padding: 0.5, maxZoom: 0.8 }}
              minZoom={0.02}
              maxZoom={2.5}
            >
              <Background color="var(--graph-background)" gap={16} />
              <Controls />
              <MiniMap zoomable pannable />
            </ReactFlow>
          )}
        </main>
      )}
    </div>
  );
};
