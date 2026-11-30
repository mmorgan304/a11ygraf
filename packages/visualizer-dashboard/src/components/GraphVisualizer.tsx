/**
 * Coordinates graph loading, dashboard views, selection, and node positions.
 * Graph construction and layout are kept outside the component so view changes
 * can reuse the same scan data without altering it.
 */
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
import { UsedBy } from "./UsedBy";
import { createGraphView } from "./graphLayout";
import type { GraphData } from "./graphLayout";

type Position = Node["position"];

/** Owns the dashboard state and connects the toolbar, graph, and detail views. */
export const GraphVisualizer: React.FC = () => {
  const [graphData, setGraphData] = useState<GraphData>({ nodes: [], edges: [] });
  const [viewMode, setViewMode] = useState<"all" | "violations" | "unverified">("violations");
  const [showIsolatedFiles, setShowIsolatedFiles] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [flowNodes, setFlowNodes, onNodesChange] = useNodesState<Node>([]);
  const [flowNodesMode, setFlowNodesMode] = useState(viewMode);
  const [expandedFiles, setExpandedFiles] = useState<Set<string>>(new Set());
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [clusterOffsets, setClusterOffsets] = useState(
    new Map<string, Position>()
  );
  const nodePositions = useRef(new Map<string, Position>());
  const clusterDragStart = useRef<{
    id: string;
    filePath: string;
    position: Position;
  } | null>(null);

  // Load the most recently exported graph when the dashboard opens.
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

  /** Loads a user-selected graph and clears positions from the previous graph. */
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
  const selectedNode = graphData.nodes?.find((node) => node.id === selectedNodeId);

  // The testing view is a list, so it only needs totals rather than a graph layout.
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

  /** Opens component usage details or toggles a file cluster in All Nodes. */
  const handleNodeClick = (_: React.MouseEvent, node: Node) => {
    if ((graphData.nodes || []).some((item) => item.id === node.id && item.type === "component")) {
      setSelectedNodeId(node.id);
      return;
    }
    const filePath = node.data.clusterKey;
    if (typeof filePath !== "string" || viewMode !== "all") return;

    setExpandedFiles((current) => {
      const next = new Set(current);
      if (next.has(filePath)) next.delete(filePath);
      else next.add(filePath);
      return next;
    });
  };

  /** Remembers a file cluster's starting position so its movement can be applied to members. */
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

  /** Persists an individual node position or moves a file cluster and its members together. */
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

    // Keep expanded members and their saved positions together when a file moves.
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

  // Restore user-dragged positions whenever the calculated view changes.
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
          usages={graphData.usages}
          packageRoots={graphData.packageRoots}
          scanGeneratedAt={graphData.generatedAt}
        />
      ) : (
        <main className="dashboard__graph">
          {/* Wait until nodes for the current view have replaced the previous view's nodes. */}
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
          {selectedNode && (
            <UsedBy node={selectedNode} usages={graphData.usages} packageRoots={graphData.packageRoots} onClose={() => setSelectedNodeId(null)} />
          )}
        </main>
      )}
    </div>
  );
};
