import { useEffect, useRef, useCallback, useMemo } from 'react';
import Sigma from 'sigma';
import type { SigmaEvents as SigmaEventMap } from 'sigma/types';
import type { NodeHoverDrawingFunction } from 'sigma/rendering';
import type Graph from 'graphology';

type SigmaEvents = {
  onClickNode?: (nodeId: string, shiftKey: boolean) => void;
  onRightClickNode?: (nodeId: string, x: number, y: number) => void;
  onClickStage?: () => void;
};

/** Dark label card; Sigma's default is a white box. */
const drawNodeHover: NodeHoverDrawingFunction = (context, data, settings) => {
  context.beginPath();
  context.arc(data.x, data.y, data.size + 2, 0, Math.PI * 2);
  context.lineWidth = 2;
  context.strokeStyle = '#FFFFFF';
  context.stroke();
  if (!data.label) return;

  const size = settings.labelSize + 1;
  context.font = `${settings.labelWeight} ${size}px ${settings.labelFont}`;
  const x = data.x + data.size + 6;
  context.beginPath();
  context.roundRect(x, data.y - size, context.measureText(data.label).width + 12, size * 2, 4);
  context.fillStyle = '#1F2937';
  context.fill();
  context.fillStyle = '#FFFFFF';
  context.fillText(data.label, x + 6, data.y + size / 3);
};

export function useSigma(
  containerRef: React.RefObject<HTMLDivElement | null>,
  graph: Graph,
  events: SigmaEvents = {}
) {
  const sigmaRef = useRef<Sigma | null>(null);

  useEffect(() => {
    if (!containerRef.current) return;

    // `allowInvalidContainer: true` lets Sigma initialise even when the host
    // element has not yet been sized by the layout engine (e.g. the right
    // sidebar just opened and the flex container is mid-transition). Sigma
    // observes the container and will resize when it gets a real width.
    const sigma = new Sigma(graph, containerRef.current, {
      allowInvalidContainer: true,
      renderEdgeLabels: false,
      defaultEdgeColor: '#374151',
      defaultNodeColor: '#3B82F6',
      labelFont: 'Inter, sans-serif',
      labelSize: 11,
      defaultDrawNodeHover: drawNodeHover,
      labelColor: { attribute: 'labelColor', color: '#9CA3AF' },
    });

    sigmaRef.current = sigma;

    // Sigma only listens to `window` resize out of the box. When an adjacent
    // panel toggles, the container resizes without a window event — observe it
    // directly so the camera/renderer stay in sync with the visible area.
    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(() => {
        const s = sigmaRef.current;
        if (!s) return;
        try {
          s.resize();
          s.refresh();
        } catch {
          // allowInvalidContainer keeps us running even when the host has 0px
          // mid-transition, but in case a version of sigma ever throws we
          // swallow it — the next tick will retry.
        }
      });
      resizeObserver.observe(containerRef.current);
    }

    return () => {
      resizeObserver?.disconnect();
      sigma.kill();
      sigmaRef.current = null;
    };
  }, [containerRef, graph]);

  useEffect(() => {
    const sigma = sigmaRef.current;
    if (!sigma) return;

    const handleClickNode: SigmaEventMap['clickNode'] = ({ node, event }) => {
      events.onClickNode?.(node, 'shiftKey' in event.original && event.original.shiftKey);
    };
    const handleRightClickNode: SigmaEventMap['rightClickNode'] = ({ node, event }) => {
      events.onRightClickNode?.(node, event.x, event.y);
    };
    const handleClickStage: SigmaEventMap['clickStage'] = () => {
      events.onClickStage?.();
    };

    sigma.on('clickNode', handleClickNode);
    sigma.on('rightClickNode', handleRightClickNode);
    sigma.on('clickStage', handleClickStage);

    return () => {
      sigma.off('clickNode', handleClickNode);
      sigma.off('rightClickNode', handleRightClickNode);
      sigma.off('clickStage', handleClickStage);
    };
  }, [events.onClickNode, events.onRightClickNode, events.onClickStage]);

  useEffect(() => {
    const sigma = sigmaRef.current;
    if (!sigma) return;

    let draggedNode: string | null = null;
    let dragged = false;
    let initialDrag: { x: number; y: number } | null = null;
    let currentDelta = { dx: 0, dy: 0 };
    type NeighborState = { initX: number; initY: number; curX: number; curY: number; factor: number };
    let neighborState = new Map<string, NeighborState>();
    let rafId: number | null = null;

    // Spring settling speed (higher = snappier); hop attenuation gives nearby nodes stronger pull.
    const SPRING = 0.3;
    const ATTENUATION: Record<number, number> = { 1: 0.9, 2: 0.4 };
    const MAX_HOP = 2;

    const stepAnimation = () => {
      let active = false;
      neighborState.forEach((s, nodeId) => {
        if (!graph.hasNode(nodeId)) return;
        const tx = s.initX + currentDelta.dx * s.factor;
        const ty = s.initY + currentDelta.dy * s.factor;
        const ex = tx - s.curX;
        const ey = ty - s.curY;
        if (Math.abs(ex) > 0.0005 || Math.abs(ey) > 0.0005) {
          s.curX += ex * SPRING;
          s.curY += ey * SPRING;
          graph.setNodeAttribute(nodeId, 'x', s.curX);
          graph.setNodeAttribute(nodeId, 'y', s.curY);
          active = true;
        }
      });
      sigma.refresh();
      if (active || draggedNode) {
        rafId = requestAnimationFrame(stepAnimation);
      } else {
        rafId = null;
      }
    };

    const ensureAnimating = () => {
      if (rafId === null) rafId = requestAnimationFrame(stepAnimation);
    };

    const onDownNode: SigmaEventMap['downNode'] = ({ node }) => {
      draggedNode = node;
      dragged = false;
      initialDrag = {
        x: graph.getNodeAttribute(node, 'x') as number,
        y: graph.getNodeAttribute(node, 'y') as number,
      };
      currentDelta = { dx: 0, dy: 0 };
      neighborState = new Map();

      // BFS up to MAX_HOP, snapshotting each neighbour's starting position.
      const visited = new Set<string>([node]);
      let frontier: string[] = [node];
      for (let hop = 1; hop <= MAX_HOP && frontier.length > 0; hop++) {
        const next: string[] = [];
        for (const n of frontier) {
          graph.forEachNeighbor(n, (nb) => {
            if (visited.has(nb)) return;
            visited.add(nb);
            const x = graph.getNodeAttribute(nb, 'x') as number;
            const y = graph.getNodeAttribute(nb, 'y') as number;
            neighborState.set(nb, {
              initX: x, initY: y, curX: x, curY: y,
              factor: ATTENUATION[hop] ?? 0,
            });
            next.push(nb);
          });
        }
        frontier = next;
      }

      sigma.getCamera().disable();
      ensureAnimating();
    };

    const captor = sigma.getMouseCaptor();

    const onMouseMove = ({ x, y }: { x: number; y: number }) => {
      if (!draggedNode || !initialDrag) return;
      dragged = true;
      const pos = sigma.viewportToGraph({ x, y });
      currentDelta = { dx: pos.x - initialDrag.x, dy: pos.y - initialDrag.y };
      graph.setNodeAttribute(draggedNode, 'x', pos.x);
      graph.setNodeAttribute(draggedNode, 'y', pos.y);
      ensureAnimating();
    };

    const onMouseUp = () => {
      sigma.getCamera().enable();
      draggedNode = null;
      initialDrag = null;
      // Keep animating so neighbours spring to rest at their final targets.
      ensureAnimating();
    };

    // Suppress clickNode when the user just finished dragging
    const onClickNode: SigmaEventMap['clickNode'] = (e) => {
      if (dragged) {
        dragged = false;
        if (typeof e.preventSigmaDefault === 'function') e.preventSigmaDefault();
      }
    };

    sigma.on('downNode', onDownNode);
    sigma.on('clickNode', onClickNode);
    captor.on('mousemovebody', onMouseMove);
    captor.on('mouseup', onMouseUp);

    return () => {
      sigma.off('downNode', onDownNode);
      sigma.off('clickNode', onClickNode);
      captor.off('mousemovebody', onMouseMove);
      captor.off('mouseup', onMouseUp);
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
    };
  }, [graph]);

  const zoomIn = useCallback(() => {
    void sigmaRef.current?.getCamera().animatedZoom({ duration: 300 });
  }, []);

  const zoomOut = useCallback(() => {
    void sigmaRef.current?.getCamera().animatedUnzoom({ duration: 300 });
  }, []);

  const focusNode = useCallback((nodeId: string, g: Graph) => {
    const sigma = sigmaRef.current;
    if (!sigma || !g.hasNode(nodeId)) return;
    // A node added moments ago has no display position until the next refresh.
    sigma.refresh();
    const nodePosition = sigma.getNodeDisplayData(nodeId);
    if (nodePosition) {
      void sigma.getCamera().animate(
        { x: nodePosition.x, y: nodePosition.y, ratio: 0.3 },
        { duration: 500 }
      );
    }
  }, []);

  /**
   * Sigma rescales every layout to fit the view, which would hide a change in
   * overall spread. Freezing the bounds makes such a change visible.
   */
  const freezeBounds = useCallback((frozen: boolean) => {
    const sigma = sigmaRef.current;
    if (!sigma) return;
    if (frozen) {
      if (!sigma.getCustomBBox()) sigma.setCustomBBox(sigma.getBBox());
    } else if (sigma.getCustomBBox()) {
      sigma.setCustomBBox(null);
      // The camera was placed for the frozen bounds.
      void sigma.getCamera().animatedReset({ duration: 300 });
    }
  }, []);

  /** Moves the camera to show the whole graph while the bounds are frozen. */
  const fitGraph = useCallback((g: Graph) => {
    const sigma = sigmaRef.current;
    const bounds = sigma?.getCustomBBox();
    if (!sigma || !bounds || g.order === 0) return;
    let [minX, maxX, minY, maxY] = [Infinity, -Infinity, Infinity, -Infinity];
    g.forEachNode((_, attrs) => {
      minX = Math.min(minX, attrs['x'] as number);
      maxX = Math.max(maxX, attrs['x'] as number);
      minY = Math.min(minY, attrs['y'] as number);
      maxY = Math.max(maxY, attrs['y'] as number);
    });
    const span = Math.max(bounds.x[1] - bounds.x[0], bounds.y[1] - bounds.y[0]) || 1;
    // Sigma maps the bounds onto a unit square centred on (0.5, 0.5).
    void sigma.getCamera().animate({
      x: 0.5 + ((minX + maxX) / 2 - (bounds.x[0] + bounds.x[1]) / 2) / span,
      y: 0.5 + ((minY + maxY) / 2 - (bounds.y[0] + bounds.y[1]) / 2) / span,
      ratio: Math.max(maxX - minX, maxY - minY) / span || 1,
    }, { duration: 500 });
  }, []);

  const refresh = useCallback(() => {
    sigmaRef.current?.refresh();
  }, []);

  // Stable return — all callbacks above have empty-deps so their identity
  // never changes; wrapping in useMemo avoids effect churn in consumers.
  return useMemo(
    () => ({ sigmaRef, zoomIn, zoomOut, focusNode, freezeBounds, fitGraph, refresh }),
    [zoomIn, zoomOut, focusNode, freezeBounds, fitGraph, refresh],
  );
}
