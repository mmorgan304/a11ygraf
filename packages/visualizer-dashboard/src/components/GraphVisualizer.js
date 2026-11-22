import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useEffect, useMemo, useRef, useState } from "react";
import { Background, Controls, MiniMap, ReactFlow, useNodesState, } from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { GraphVisualizerToolbar } from "./GraphVisualizerToolbar";
import { NeedsTestingList } from "./NeedsTestingList";
import { createGraphView } from "./graphLayout";
export const GraphVisualizer = () => {
    const [graphData, setGraphData] = useState({ nodes: [], edges: [] });
    const [viewMode, setViewMode] = useState("violations");
    const [showIsolatedFiles, setShowIsolatedFiles] = useState(false);
    const [loadError, setLoadError] = useState(null);
    const [flowNodes, setFlowNodes, onNodesChange] = useNodesState([]);
    const [expandedFiles, setExpandedFiles] = useState(new Set());
    const [clusterOffsets, setClusterOffsets] = useState(new Map());
    const nodePositions = useRef(new Map());
    const clusterDragStart = useRef(null);
    useEffect(() => {
        fetch("/graph-data.json")
            .then((response) => {
            if (!response.ok) {
                throw new Error("graph-data.json not found in public folder");
            }
            return response.json();
        })
            .then(setGraphData)
            .catch((error) => setLoadError(error.message));
    }, []);
    const handleFileUpload = (event) => {
        const file = event.target.files?.[0];
        if (!file)
            return;
        const reader = new FileReader();
        reader.onload = (loadEvent) => {
            try {
                const parsed = JSON.parse(loadEvent.target?.result);
                nodePositions.current.clear();
                setClusterOffsets(new Map());
                setGraphData(parsed);
                setLoadError(null);
            }
            catch {
                alert("Invalid graph-data.json file.");
            }
        };
        reader.readAsText(file);
    };
    const needsTesting = useMemo(() => (graphData.nodes || [])
        .filter((node) => node.status === "unverified")
        .sort((a, b) => a.label.localeCompare(b.label) || a.id.localeCompare(b.id)), [graphData]);
    const graphView = useMemo(() => {
        if (viewMode === "unverified") {
            return {
                nodes: [],
                edges: [],
                totalViolations: (graphData.nodes || []).filter((node) => node.status === "violation").length,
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
    }, [
        graphData,
        needsTesting,
        viewMode,
        showIsolatedFiles,
        expandedFiles,
        clusterOffsets,
    ]);
    const handleNodeClick = (_, node) => {
        const filePath = node.data.clusterKey;
        if (typeof filePath !== "string" || viewMode !== "all")
            return;
        setExpandedFiles((current) => {
            const next = new Set(current);
            if (next.has(filePath))
                next.delete(filePath);
            else
                next.add(filePath);
            return next;
        });
    };
    const handleNodeDragStart = (_, node) => {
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
    const handleNodeDragStop = (_, node) => {
        const dragStart = clusterDragStart.current;
        clusterDragStart.current = null;
        if (!dragStart || dragStart.id !== node.id)
            return;
        const delta = {
            x: node.position.x - dragStart.position.x,
            y: node.position.y - dragStart.position.y,
        };
        if (delta.x === 0 && delta.y === 0)
            return;
        setClusterOffsets((current) => {
            const next = new Map(current);
            const previous = next.get(dragStart.filePath) || { x: 0, y: 0 };
            next.set(dragStart.filePath, {
                x: previous.x + delta.x,
                y: previous.y + delta.y,
            });
            return next;
        });
        const memberIds = new Set((graphData.nodes || [])
            .filter((member) => {
            const memberFile = member.filePath || member.id.split("::")[0] || member.id;
            return memberFile === dragStart.filePath;
        })
            .map((member) => member.id));
        memberIds.forEach((id) => {
            const position = nodePositions.current.get(id);
            if (position) {
                nodePositions.current.set(id, {
                    x: position.x + delta.x,
                    y: position.y + delta.y,
                });
            }
        });
        setFlowNodes((current) => current.map((member) => memberIds.has(member.id)
            ? {
                ...member,
                position: {
                    x: member.position.x + delta.x,
                    y: member.position.y + delta.y,
                },
            }
            : member));
    };
    useEffect(() => {
        setFlowNodes((currentNodes) => {
            const currentPositions = new Map(currentNodes.map((node) => [node.id, node.position]));
            return graphView.nodes.map((node) => ({
                ...node,
                position: nodePositions.current.get(node.id) ||
                    currentPositions.get(node.id) ||
                    node.position,
            }));
        });
    }, [graphView.nodes, setFlowNodes]);
    useEffect(() => {
        flowNodes.forEach((node) => {
            nodePositions.current.set(node.id, node.position);
        });
    }, [flowNodes]);
    return (_jsxs("div", { className: "dashboard", children: [_jsx(GraphVisualizerToolbar, { nodeCount: graphView.nodes.length, edgeCount: graphView.edges.length, totalViolations: graphView.totalViolations, totalUnverified: graphView.totalUnverified, hiddenIsolatedNodes: graphView.hiddenIsolatedNodes, loadError: loadError, viewMode: viewMode, showIsolatedFiles: showIsolatedFiles, onChangeViewMode: setViewMode, onToggleIsolatedFiles: () => setShowIsolatedFiles((current) => !current), onFileUpload: handleFileUpload }), viewMode === "unverified" ? (_jsx(NeedsTestingList, { nodes: needsTesting })) : (_jsx("div", { className: "dashboard__graph", children: _jsxs(ReactFlow, { nodes: flowNodes, edges: graphView.edges, onNodesChange: onNodesChange, onNodeClick: handleNodeClick, onNodeDragStart: handleNodeDragStart, onNodeDragStop: handleNodeDragStop, fitView: true, fitViewOptions: { padding: 0.15 }, minZoom: 0.02, maxZoom: 2.5, children: [_jsx(Background, { color: "var(--graph-background)", gap: 16 }), _jsx(Controls, {}), _jsx(MiniMap, { zoomable: true, pannable: true })] }) }))] }));
};
