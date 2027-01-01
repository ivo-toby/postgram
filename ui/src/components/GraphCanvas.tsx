import { useRef, useEffect, useCallback, useState, type ReactNode } from 'react';
import { useSigma } from '../hooks/useSigma.ts';
import { useGraphStyling } from '../hooks/useGraphStyling.ts';
import type { ActivityFeed } from '../hooks/useActivityStream.ts';
import { useLiveGraph } from '../hooks/useLiveGraph.ts';
import { useLayout } from '../hooks/useLayout.ts';
import type { LayoutType, Physics } from '../hooks/useLayout.ts';
import type { useGraph } from '../hooks/useGraph.ts';
import type { ApiClient } from '../lib/api.ts';
import type { PathHighlight } from '../lib/graphPath.ts';
import GraphControls from './GraphControls.tsx';

/** A request to fly to a node; a new object repeats the flight. */
export type FocusRequest = { id: string };

type Props = {
  graphHook: ReturnType<typeof useGraph>;
  api: ApiClient;
  depth: number;
  selectedId: string | null;
  path: PathHighlight | null;
  physics: Physics;
  activity: ActivityFeed;
  showArchived: boolean;
  /** Changes when a bulk load finished and the layout should run again. */
  layoutRevision: number;
  onNodeClick: (nodeId: string) => void;
  onNodeShiftClick: (nodeId: string) => void;
  onStageClick: () => void;
  focus: FocusRequest | null;
  /** Overlays inside the canvas area. */
  children?: ReactNode;
};

/** How long after a flight a settling layout may still correct the camera. */
const REFOCUS_WINDOW_MS = 3_000;
const PHYSICS_DELAY_MS = 150;

type ContextMenu = { nodeId: string; x: number; y: number } | null;

export default function GraphCanvas({
  graphHook, api, depth, selectedId, path, physics, activity, showArchived, layoutRevision,
  onNodeClick, onNodeShiftClick, onStageClick, focus, children,
}: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [contextMenu, setContextMenu] = useState<ContextMenu>(null);
  const loadingRef = useRef(new Set<string>());

  const expandNode = useCallback((nodeId: string) => {
    if (loadingRef.current.has(nodeId)) return;
    loadingRef.current.add(nodeId);
    api.expandGraph(nodeId, { depth }).then(data => {
      graphHook.addNeighbours(data.entities, nodeId);
      graphHook.addEdges(data.edges);
    }).catch(console.error).finally(() => {
      loadingRef.current.delete(nodeId);
    });
  }, [api, depth, graphHook]);

  const handleClickNode = useCallback((nodeId: string, shiftKey: boolean) => {
    if (shiftKey) onNodeShiftClick(nodeId);
    else onNodeClick(nodeId);
    expandNode(nodeId);
  }, [onNodeClick, onNodeShiftClick, expandNode]);

  const handleRightClickNode = useCallback((nodeId: string, x: number, y: number) => {
    setContextMenu({ nodeId, x, y });
  }, []);

  const handleClickStage = useCallback(() => {
    setContextMenu(null);
    onStageClick();
  }, [onStageClick]);

  const sigmaControls = useSigma(containerRef, graphHook.graph, {
    onClickNode: handleClickNode,
    onRightClickNode: handleRightClickNode,
    onClickStage: handleClickStage,
  });

  const { pulse } = useGraphStyling(sigmaControls.sigmaRef, graphHook.graph, { focusId: selectedId, path });
  useLiveGraph({ activity, api, target: graphHook, pulse, keepDeleted: showArchived });

  const flightRef = useRef<{ id: string; at: number } | null>(null);
  const fitWhenSettledRef = useRef(false);
  const handleSettled = useCallback(() => {
    if (fitWhenSettledRef.current) {
      fitWhenSettledRef.current = false;
      sigmaControls.fitGraph(graphHook.graph);
      return;
    }
    const flight = flightRef.current;
    if (flight && Date.now() - flight.at < REFOCUS_WINDOW_MS) {
      sigmaControls.focusNode(flight.id, graphHook.graph);
    }
  }, [sigmaControls, graphHook]);

  const layoutHook = useLayout(graphHook.graph, physics, handleSettled);

  /** Lets the view follow the layout again after a slider froze its bounds. */
  const releaseBounds = useCallback(() => {
    fitWhenSettledRef.current = false;
    sigmaControls.freezeBounds(false);
  }, [sigmaControls]);

  // Bounds frozen for the old content do not fit a cleared and reloaded graph.
  useEffect(() => {
    const { graph } = graphHook;
    graph.on('cleared', releaseBounds);
    return () => { graph.off('cleared', releaseBounds); };
  }, [graphHook, releaseBounds]);

  // Run the force layout when the first nodes arrive and after each bulk load.
  useEffect(() => {
    releaseBounds();
    if (graphHook.graph.order > 0) {
      layoutHook.startForce();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [graphHook.graph.order > 0, layoutRevision]);

  // Stop FA2 worker on unmount to avoid orphaned WebWorkers
  useEffect(() => () => layoutHook.stopWorker(), []);

  // Re-run the layout from the current positions when a slider moves.
  const appliedPhysicsRef = useRef(physics);
  useEffect(() => {
    if (appliedPhysicsRef.current === physics) return;
    const timer = setTimeout(() => {
      appliedPhysicsRef.current = physics;
      sigmaControls.freezeBounds(true);
      // The spread changes, so bring the camera along afterwards.
      if (selectedId) flightRef.current = { id: selectedId, at: Date.now() };
      fitWhenSettledRef.current = !selectedId;
      layoutHook.switchLayout('force');
    }, PHYSICS_DELAY_MS);
    return () => clearTimeout(timer);
  }, [physics, layoutHook, sigmaControls, selectedId]);

  // Fly to a requested node and load its neighbours. The order dependency
  // retries once the node arrives with a later load.
  const handledFocusRef = useRef<FocusRequest | null>(null);
  useEffect(() => {
    if (!focus || handledFocusRef.current === focus) return;
    if (!graphHook.graph.hasNode(focus.id)) return;
    handledFocusRef.current = focus;
    flightRef.current = { id: focus.id, at: Date.now() };
    sigmaControls.focusNode(focus.id, graphHook.graph);
    expandNode(focus.id);
  }, [focus, sigmaControls, expandNode, graphHook.graph, graphHook.graph.order]);

  const handleLayoutChange = useCallback((next: LayoutType) => {
    releaseBounds();
    layoutHook.switchLayout(next, next === 'semantic' ? { api } : undefined);
    // Refresh sigma after layout positions have been written (semantic refreshes
    // again when the worker resolves, which is handled inside the hook).
    sigmaControls.refresh();
  }, [layoutHook, sigmaControls, releaseBounds, api]);

  // When the semantic layout finishes computing, the hook mutates node positions
  // directly; trigger a sigma refresh so the new positions paint.
  useEffect(() => {
    if (!layoutHook.layoutLoading) sigmaControls.refresh();
  }, [layoutHook.layoutLoading, sigmaControls]);

  useEffect(() => {
    if (!contextMenu) return;
    const handleClick = () => setContextMenu(null);
    window.addEventListener('click', handleClick);
    return () => window.removeEventListener('click', handleClick);
  }, [contextMenu]);

  return (
    <div className="relative w-full h-full">
      <div ref={containerRef} className="w-full h-full" />

      <GraphControls
        layout={layoutHook.layout}
        onLayoutChange={handleLayoutChange}
        onZoomIn={sigmaControls.zoomIn}
        onZoomOut={sigmaControls.zoomOut}
        onRedraw={() => { releaseBounds(); layoutHook.switchLayout('force'); }}
        nodeCount={graphHook.graph.order}
        layoutLoading={layoutHook.layoutLoading}
      />

      {children}

      {/* Context menu */}
      {contextMenu && (
        <div
          className="absolute bg-gray-800 border border-gray-700 rounded-lg shadow-xl py-1 z-20 min-w-40"
          style={{ left: contextMenu.x, top: contextMenu.y }}
        >
          {[
            {
              label: 'Expand neighbours',
              action: () => { expandNode(contextMenu.nodeId); setContextMenu(null); }
            },
            {
              label: 'Copy ID',
              action: () => { void navigator.clipboard.writeText(contextMenu.nodeId); setContextMenu(null); }
            },
          ].map(item => (
            <button
              key={item.label}
              onClick={item.action}
              className="w-full text-left px-3 py-1.5 text-sm text-gray-200 hover:bg-gray-700"
            >
              {item.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
