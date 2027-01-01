import { useMemo } from 'react';
import Graph from 'graphology';
import type { Entity, Edge, GraphHub, GraphNeighbour } from '../lib/types.ts';
import { getNodeColor, getNodeSize } from '../lib/nodeStyles.ts';
import { EDGE_COLOR } from '../lib/graphStyle.ts';
import { entityTitle } from '../lib/entityTitle.ts';

type NodeInput = GraphNeighbour & { enrichment_status?: string | null };

function createGraphStore() {
  const graph = new Graph({ multi: false, type: 'directed' });
  let hiddenTypes = new Set<string>();
  let hiddenRelations = new Set<string>();

  /** The server degree also counts edges that are not loaded yet. */
  function updateSize(id: string) {
    const known = (graph.getNodeAttribute(id, 'hubDegree') as number | undefined) ?? 0;
    const type = graph.getNodeAttribute(id, 'entityType') as string;
    graph.setNodeAttribute(id, 'size', getNodeSize(type, Math.max(known, graph.degree(id))));
  }

  function addNodes(entities: NodeInput[], nearId?: string) {
    const near = nearId !== undefined && graph.hasNode(nearId)
      ? {
          x: graph.getNodeAttribute(nearId, 'x') as number,
          y: graph.getNodeAttribute(nearId, 'y') as number,
        }
      : null;
    // New neighbours start close to the node they were expanded from.
    const spread = near ? 10 : 100;
    for (const entity of entities) {
      if (graph.hasNode(entity.id)) continue;
      graph.addNode(entity.id, {
        x: (near?.x ?? 0) + (Math.random() - 0.5) * spread,
        y: (near?.y ?? 0) + (Math.random() - 0.5) * spread,
        size: getNodeSize(entity.type, 0),
        color: getNodeColor(entity.type),
        label: entityTitle(entity, 60) || entity.type,
        type: 'circle',
        entityType: entity.type,
        enrichment_status: entity.enrichment_status ?? null,
        hidden: hiddenTypes.has(entity.type),
      });
    }
  }

  function addEdges(edges: Edge[]) {
    for (const edge of edges) {
      if (
        graph.hasEdge(edge.id) ||
        !graph.hasNode(edge.source_id) ||
        !graph.hasNode(edge.target_id) ||
        graph.hasDirectedEdge(edge.source_id, edge.target_id)
      ) continue;
      graph.addEdgeWithKey(edge.id, edge.source_id, edge.target_id, {
        label: edge.relation,
        color: EDGE_COLOR,
        size: edge.confidence === 1 && edge.source === null ? 2 : 1,
        hidden: hiddenRelations.has(edge.relation),
      });
      updateSize(edge.source_id);
      updateSize(edge.target_id);
    }
  }

  return {
    graph,
    addEntities: (entities: Entity[]) => addNodes(entities),
    addNeighbours: addNodes,
    addEdges,

    /** Replaces the drawn edges of one node with the given ones. */
    syncEdges(id: string, edges: Edge[]) {
      if (!graph.hasNode(id)) return;
      const current = new Set(edges.map(edge => edge.id));
      for (const key of graph.edges(id).filter(drawn => !current.has(drawn))) {
        const other = graph.opposite(id, key);
        graph.dropEdge(key);
        updateSize(other);
      }
      updateSize(id);
      addEdges(edges);
    },

    addHubs(hubs: GraphHub[]) {
      addNodes(hubs);
      for (const hub of hubs) {
        graph.setNodeAttribute(hub.id, 'hubDegree', hub.degree);
        updateSize(hub.id);
      }
    },

    setHiddenTypes(types: Set<string>) {
      hiddenTypes = types;
      graph.forEachNode((id, attrs) => {
        const hidden = types.has(attrs['entityType'] as string);
        if (attrs['hidden'] !== hidden) graph.setNodeAttribute(id, 'hidden', hidden);
      });
    },

    setHiddenRelations(relations: Set<string>) {
      hiddenRelations = relations;
      graph.forEachEdge((id, attrs) => {
        const hidden = relations.has(attrs['label'] as string);
        if (attrs['hidden'] !== hidden) graph.setEdgeAttribute(id, 'hidden', hidden);
      });
    },

    getLoadedRelations(): Set<string> {
      const relations = new Set<string>();
      graph.forEachEdge((_, attrs) => {
        if (attrs['label']) relations.add(attrs['label'] as string);
      });
      return relations;
    },

    hasNode: (id: string) => graph.hasNode(id),

    /** Adds the entity, or refreshes the label when it is already there. */
    putEntity(entity: Entity, nearId?: string) {
      addNodes([entity], nearId);
      graph.setNodeAttribute(entity.id, 'label', entityTitle(entity, 60) || entity.type);
    },

    removeNode(id: string) {
      if (!graph.hasNode(id)) return;
      const neighbours = graph.neighbors(id);
      graph.dropNode(id);
      neighbours.forEach(updateSize);
    },

    clear() {
      graph.clear();
    },
  };
}

export function useGraph() {
  return useMemo(createGraphStore, []);
}
