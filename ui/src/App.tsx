import { useState, useCallback, useEffect, useMemo, useRef, lazy, Suspense } from 'react';
import LoginScreen from './components/LoginScreen.tsx';
import AdminAuth from './components/admin/AdminAuth.tsx';
import MainLayout from './components/MainLayout.tsx';
import GraphCanvas, { type FocusRequest } from './components/GraphCanvas.tsx';
import GraphPhysics from './components/GraphPhysics.tsx';
import TopHubs from './components/TopHubs.tsx';
import PathBreadcrumb from './components/PathBreadcrumb.tsx';
import CommandBar from './components/CommandBar.tsx';
import ActivityDrawer from './components/ActivityDrawer.tsx';
import SearchBox from './components/SearchBox.tsx';
import SearchResults from './components/SearchResults.tsx';
import FilterChips from './components/FilterChips.tsx';
import RelationChips from './components/RelationChips.tsx';
import DepthSlider from './components/DepthSlider.tsx';
import StatusWidget from './components/StatusWidget.tsx';
import EntityDetail from './components/EntityDetail.tsx';
import EdgeList from './components/EdgeList.tsx';
import EntityActions from './components/EntityActions.tsx';
import SearchPage from './components/SearchPage.tsx';
import TasksPage from './components/TasksPage.tsx';
import WherePage from './components/WherePage.tsx';
import TopBar, { type Page } from './components/TopBar.tsx';

const ProjectorPage = lazy(() => import('./components/ProjectorPage.tsx'));
import { useApi } from './hooks/useApi.ts';
import { useGraph } from './hooks/useGraph.ts';
import { useSearch } from './hooks/useSearch.ts';
import { useQueue } from './hooks/useQueue.ts';
import { useEntityDetail } from './hooks/useEntityDetail.ts';
import { useActivityStream } from './hooks/useActivityStream.ts';
import { usePathTrace } from './hooks/usePathTrace.ts';
import { DEFAULT_PHYSICS, type Physics } from './hooks/useLayout.ts';
import { loadHubEdges } from './lib/graphData.ts';
import { ENTITY_TYPES } from './lib/graphCommands.ts';
import { storeProjectorMode } from './lib/projectorMode.ts';
import { pathHighlightOf } from './lib/graphPath.ts';
import type { Entity, GraphHub } from './lib/types.ts';

const STORAGE_KEY = 'pgm_api_key';
const PAGE_STORAGE_KEY = 'pgm_current_page';
const SHOW_ARCHIVED_KEY = 'pgm_show_archived';
const PHYSICS_KEY = 'pgm_graph_physics';
const TOP_HUBS = 15;
const UUID_RE = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

type RegularPage = Exclude<Page, 'admin'>;

function readStoredRegularPage(): RegularPage {
  const saved = localStorage.getItem(PAGE_STORAGE_KEY);
  if (saved === 'graph' || saved === 'projector' || saved === 'tasks' || saved === 'where') return saved;
  return 'search';
}

function pageFromLocation(): Page {
  if (window.location.pathname.startsWith('/admin')) return 'admin';
  return readStoredRegularPage();
}

function readStoredPhysics(): Physics {
  try {
    const saved = JSON.parse(localStorage.getItem(PHYSICS_KEY) ?? '{}') as Partial<Physics>;
    const { repel, linkLength } = saved;
    if (typeof repel === 'number' && repel > 0 && typeof linkLength === 'number' && linkLength > 0) {
      return { repel, linkLength };
    }
  } catch {
    // fall through to the defaults
  }
  return DEFAULT_PHYSICS;
}

export default function App() {
  const [apiKey, setApiKey] = useState<string | null>(() => localStorage.getItem(STORAGE_KEY));
  const [currentPage, setCurrentPage] = useState<Page>(() => pageFromLocation());

  useEffect(() => {
    function handlePopState() {
      setCurrentPage(pageFromLocation());
    }

    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
    };
  }, []);

  const handleLogout = useCallback(() => {
    localStorage.removeItem(STORAGE_KEY);
    setApiKey(null);
  }, []);

  const handleLogin = useCallback((key: string) => {
    localStorage.setItem(STORAGE_KEY, key);
    setApiKey(key);
  }, []);

  const handleNavigate = useCallback((page: Page) => {
    if (page === 'admin') {
      window.history.pushState({}, '', '/admin');
      setCurrentPage('admin');
      return;
    }

    localStorage.setItem(PAGE_STORAGE_KEY, page);
    setCurrentPage(page);
  }, []);

  const handleAdminBack = useCallback(() => {
    window.history.pushState({}, '', '/');
    setCurrentPage(readStoredRegularPage());
  }, []);

  if (currentPage === 'admin') {
    return <AdminAuth onBack={handleAdminBack} />;
  }

  if (!apiKey) {
    return <LoginScreen onLogin={handleLogin} />;
  }

  return (
    <AuthenticatedApp
      apiKey={apiKey}
      currentPage={currentPage}
      onLogout={handleLogout}
      onNavigate={handleNavigate}
    />
  );
}

function AuthenticatedApp({
  apiKey,
  currentPage,
  onLogout,
  onNavigate,
}: {
  apiKey: string;
  currentPage: RegularPage;
  onLogout: () => void;
  onNavigate: (page: Page) => void;
}) {
  const [graphLoaded, setGraphLoaded] = useState(false);
  const [rightOpen, setRightOpen] = useState(false);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [focus, setFocus] = useState<FocusRequest | null>(null);
  const [hubs, setHubs] = useState<GraphHub[] | null>(null);
  const [hubsError, setHubsError] = useState<string | null>(null);
  const [layoutRevision, setLayoutRevision] = useState(0);
  const [physics, setPhysics] = useState<Physics>(readStoredPhysics);
  const [depth, setDepth] = useState(1);
  const [visibleTypes, setVisibleTypes] = useState<Set<string>>(new Set(ENTITY_TYPES));
  const [hiddenRelations, setHiddenRelations] = useState<Set<string>>(new Set<string>());
  const [loadedRelations, setLoadedRelations] = useState<Set<string>>(new Set<string>());
  const [showArchived, setShowArchived] = useState<boolean>(() => {
    return localStorage.getItem(SHOW_ARCHIVED_KEY) === 'true';
  });

  const api = useApi({ apiKey, onUnauthorized: onLogout });
  const graphHook = useGraph();
  const searchHook = useSearch(api);
  const queueHook = useQueue(api);
  const detailHook = useEntityDetail(api, selectedNodeId);
  const { trace, run: runPathTrace, clear: clearPath } = usePathTrace(api);
  const activity = useActivityStream(api, currentPage === 'graph' || currentPage === 'projector');

  useEffect(() => {
    if (!apiKey) return;
    if (currentPage !== 'graph') return;
    if (graphLoaded) return;
    let cancelled = false;
    async function load() {
      let offset = 0;
      const limit = 500;
      while (true) {
        const result = await api.listEntities({ limit, offset, include_archived: showArchived });
        if (cancelled) return;
        // `/api/search` and graph expansion both hide archived entities on
        // the server; exclude them here too so the graph matches unless the
        // user explicitly opts in.
        const items = showArchived
          ? (result.items as Entity[])
          : (result.items as Entity[]).filter(e => e.status !== 'archived');
        graphHook.addEntities(items);
        if (result.items.length < limit) break;
        offset += limit;
      }
      if (cancelled) return;
      setGraphLoaded(true);
      setLayoutRevision(revision => revision + 1);
    }
    load().catch(console.error);
    return () => { cancelled = true; };
  }, [apiKey, currentPage, graphLoaded, showArchived]);

  // Top hubs for the sidebar, plus their edges so the graph has a real
  // structure before anything is clicked.
  useEffect(() => {
    if (currentPage !== 'graph' || !graphLoaded) return;
    let cancelled = false;
    setHubsError(null);
    loadHubEdges(api, {
      limit: TOP_HUBS,
      isCancelled: () => cancelled,
      onHubs: loaded => {
        setHubs(loaded);
        graphHook.addHubs(loaded);
      },
    }).then(({ entities, edges }) => {
      if (cancelled) return;
      graphHook.addNeighbours(entities);
      graphHook.addEdges(edges);
      setLayoutRevision(revision => revision + 1);
    }).catch((error: unknown) => {
      if (!cancelled) setHubsError(error instanceof Error ? error.message : 'Could not load hubs');
    });
    return () => { cancelled = true; };
  }, [api, currentPage, graphLoaded, graphHook]);

  // Nodes and edges arrive from expansion, paths, hubs and live activity; the new
  // set re-renders the relation chips and the labels read from the graph.
  useEffect(() => {
    const { graph } = graphHook;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const update = () => {
      clearTimeout(timer);
      timer = setTimeout(() => setLoadedRelations(graphHook.getLoadedRelations()), 50);
    };
    update();
    graph.on('nodeAdded', update);
    graph.on('edgeAdded', update);
    graph.on('edgeDropped', update);
    graph.on('cleared', update);
    return () => {
      clearTimeout(timer);
      graph.off('nodeAdded', update);
      graph.off('edgeAdded', update);
      graph.off('edgeDropped', update);
      graph.off('cleared', update);
    };
  }, [graphHook]);

  useEffect(() => {
    graphHook.setHiddenTypes(new Set(ENTITY_TYPES.filter(type => !visibleTypes.has(type))));
  }, [graphHook, visibleTypes]);

  useEffect(() => {
    graphHook.setHiddenRelations(hiddenRelations);
  }, [graphHook, hiddenRelations]);

  useEffect(() => {
    localStorage.setItem(PHYSICS_KEY, JSON.stringify(physics));
  }, [physics]);

  const handleToggleArchived = useCallback(() => {
    const next = !showArchived;
    localStorage.setItem(SHOW_ARCHIVED_KEY, String(next));
    // Clear the current graph and force a reload so the toggle applies.
    graphHook.clear();
    clearPath();
    setGraphLoaded(false);
    setShowArchived(next);
  }, [showArchived, graphHook, clearPath]);

  // Counts selections, so a slow lookup can tell that the user moved on.
  const selectionRef = useRef(0);

  const selectNode = useCallback((nodeId: string) => {
    selectionRef.current += 1;
    setSelectedNodeId(nodeId);
    setRightOpen(true);
  }, []);

  const handleNodeClick = useCallback((nodeId: string) => {
    clearPath();
    setFocus(null);
    selectNode(nodeId);
  }, [clearPath, selectNode]);

  /** Selects a node and flies to it, fetching it first if it is not loaded. */
  const flyToNode = useCallback((nodeId: string) => {
    selectNode(nodeId);
    if (graphHook.graph.hasNode(nodeId)) {
      setFocus({ id: nodeId });
      return;
    }
    api.getEntity(nodeId).then(({ entity }) => {
      graphHook.addEntities([entity]);
      setFocus({ id: nodeId });
    }).catch(console.error); // the inspector shows why it could not load
  }, [api, graphHook, selectNode]);

  const openNode = useCallback((nodeId: string) => {
    clearPath();
    flyToNode(nodeId);
  }, [clearPath, flyToNode]);

  const handleOpenInGraph = useCallback((nodeId: string) => {
    onNavigate('graph');
    openNode(nodeId);
  }, [onNavigate, openNode]);

  const handleStageClick = useCallback(() => {
    selectionRef.current += 1;
    setRightOpen(false);
    setSelectedNodeId(null);
    clearPath();
    setFocus(null);
  }, [clearPath]);

  const tracePath = useCallback(async (from: string, to: string) => {
    selectNode(from);
    const path = await runPathTrace(from, to);
    if (!path) return;
    graphHook.addNeighbours(path.entities, from);
    graphHook.addEdges(path.edges);
  }, [graphHook, runPathTrace, selectNode]);

  const handleNodeShiftClick = useCallback((nodeId: string) => {
    if (selectedNodeId && selectedNodeId !== nodeId) void tracePath(selectedNodeId, nodeId);
    else handleNodeClick(nodeId);
  }, [selectedNodeId, tracePath, handleNodeClick]);

  /** A path end typed by hand: an id, the exact name of a loaded node, or a search. */
  const resolveEntity = useCallback(async (text: string): Promise<string | null> => {
    if (UUID_RE.test(text)) return text.toLowerCase();
    const wanted = text.toLowerCase();
    const loaded = graphHook.graph.findNode(
      (_, attrs) => String(attrs['label'] ?? '').toLowerCase() === wanted
    );
    if (loaded) return loaded;
    const { results } = await api.searchEntities({ query: text, limit: 1 });
    return results[0]?.entity.id ?? null;
  }, [api, graphHook]);

  const handleTraceCommand = useCallback(async (from: string, to: string): Promise<string | null> => {
    const selection = ++selectionRef.current;
    try {
      const [fromId, toId] = await Promise.all([resolveEntity(from), resolveEntity(to)]);
      if (selection !== selectionRef.current) return null;
      if (!fromId || !toId) return `Nothing found for “${fromId ? to : from}”`;
      if (fromId === toId) return 'Both names lead to the same entity';
      // Waits for the node when the path still has to load it.
      setFocus({ id: fromId });
      void tracePath(fromId, toId);
      return null;
    } catch (error) {
      return error instanceof Error ? error.message : 'Search failed';
    }
  }, [resolveEntity, tracePath]);

  const getNodeLabel = useCallback((id: string): string | null =>
    graphHook.graph.hasNode(id) ? String(graphHook.graph.getNodeAttribute(id, 'label')) : null,
  [graphHook]);

  const pathHighlight = useMemo(
    () => trace.status === 'found' ? pathHighlightOf(trace.path) : null,
    [trace]
  );

  const handleTypeToggle = useCallback((type: string) => {
    setVisibleTypes(prev => {
      const next = new Set(prev);
      if (next.has(type)) next.delete(type); else next.add(type);
      return next;
    });
  }, []);

  const handleRelationToggle = useCallback((relation: string) => {
    setHiddenRelations(prev => {
      const next = new Set(prev);
      if (next.has(relation)) next.delete(relation); else next.add(relation);
      return next;
    });
  }, []);

  if (currentPage === 'search') {
    return (
      <div className="flex flex-col h-full bg-gray-950">
        <TopBar onLogout={onLogout} currentPage={currentPage} onNavigate={onNavigate} />
        <div className="flex-1 min-h-0">
          <SearchPage api={api} onOpenInGraph={handleOpenInGraph} />
        </div>
      </div>
    );
  }

  if (currentPage === 'projector') {
    return (
      <div className="flex flex-col h-full bg-gray-950">
        <TopBar onLogout={onLogout} currentPage={currentPage} onNavigate={onNavigate} />
        <div className="flex-1 min-h-0">
          <Suspense
            fallback={
              <div className="flex items-center justify-center h-full text-sm text-gray-500">
                Loading projector…
              </div>
            }
          >
            <ProjectorPage api={api} activity={activity} onOpenInGraph={handleOpenInGraph} />
          </Suspense>
        </div>
      </div>
    );
  }

  if (currentPage === 'tasks') {
    return (
      <div className="flex flex-col h-full bg-gray-950">
        <TopBar onLogout={onLogout} currentPage={currentPage} onNavigate={onNavigate} />
        <div className="flex-1 min-h-0">
          <TasksPage api={api} />
        </div>
      </div>
    );
  }

  if (currentPage === 'where') {
    return (
      <div className="flex flex-col h-full bg-gray-950">
        <TopBar onLogout={onLogout} currentPage={currentPage} onNavigate={onNavigate} />
        <div className="flex-1 min-h-0">
          <WherePage api={api} />
        </div>
      </div>
    );
  }

  const leftContent = (
    <div className="flex flex-col gap-4 p-3 h-full">
      <SearchBox value={searchHook.query} onChange={searchHook.search} />
      {searchHook.loading && <p className="text-xs text-gray-500 px-1">Searching…</p>}
      <SearchResults results={searchHook.results} onSelect={openNode} />

      <div className="border-t border-gray-800 pt-3">
        <p className="text-xs text-gray-500 uppercase tracking-wide mb-2 px-1">Top hubs</p>
        <TopHubs hubs={hubs} error={hubsError} selectedId={selectedNodeId} onSelect={hub => openNode(hub.id)} />
      </div>

      <div className="border-t border-gray-800 pt-3">
        <p className="text-xs text-gray-500 uppercase tracking-wide mb-2 px-1">Entity types</p>
        <FilterChips types={ENTITY_TYPES} visible={visibleTypes} onToggle={handleTypeToggle} />
      </div>

      {loadedRelations.size > 0 && (
        <div className="border-t border-gray-800 pt-3">
          <p className="text-xs text-gray-500 uppercase tracking-wide mb-2 px-1">Relations</p>
          <RelationChips
            relations={[...loadedRelations]}
            visible={new Set([...loadedRelations].filter(relation => !hiddenRelations.has(relation)))}
            onToggle={handleRelationToggle}
          />
        </div>
      )}

      <div className="border-t border-gray-800 pt-3">
        <DepthSlider value={depth} onChange={setDepth} />
      </div>

      <div className="border-t border-gray-800 pt-3 px-1">
        <GraphPhysics value={physics} onChange={setPhysics} />
      </div>

      <div className="border-t border-gray-800 pt-3 px-1">
        <label className="flex items-center gap-2 text-xs text-gray-300 cursor-pointer">
          <input
            type="checkbox"
            checked={showArchived}
            onChange={handleToggleArchived}
            className="accent-blue-500"
          />
          <span>Include archived</span>
        </label>
        <p className="text-[10px] text-gray-600 mt-1">
          Search and expansion hide archived entities server-side.
        </p>
      </div>

      <div className="mt-auto -mx-3 -mb-3">
        <StatusWidget status={queueHook.status} />
      </div>
    </div>
  );

  const inspector =
    detailHook.loading ? (
      <div className="text-gray-500 text-sm">Loading…</div>
    ) : detailHook.error && !detailHook.entity ? (
      <div className="flex flex-col gap-3 text-sm">
        <div className="px-3 py-2 rounded-lg bg-red-500/10 border border-red-500/30 text-red-300">
          Could not load entity: {detailHook.error}
        </div>
        <p className="text-gray-500 text-xs">
          This node may have been deleted or is archived. Enable “Include archived” in the sidebar to see archived entities in the graph.
        </p>
      </div>
    ) : detailHook.entity ? (
      <div className="flex flex-col gap-6">
        <EntityDetail
          entity={detailHook.entity}
          api={api}
          onUpdate={detailHook.updateEntity}
        />
        <div className="border-t border-gray-800 pt-4">
          <p className="text-xs text-gray-500 uppercase tracking-wide mb-3">Connections</p>
          <EdgeList
            edges={detailHook.edges}
            entityId={detailHook.entity.id}
            onNavigate={openNode}
            getLabel={(id) =>
              getNodeLabel(id) ?? id.slice(0, 8)
            }
          />
        </div>
        <div className="border-t border-gray-800 pt-4">
          <EntityActions
            entity={detailHook.entity}
            api={api}
            onDelete={() => { if (selectedNodeId && !showArchived) graphHook.removeNode(selectedNodeId); handleStageClick(); }}
            onNoteCreated={newEntity => { graphHook.addEntities([newEntity]); }}
            onLinked={() => { /* edges reload on next expand */ }}
          />
        </div>
      </div>
    ) : null;

  return (
    <MainLayout
      onLogout={onLogout}
      currentPage={currentPage}
      onNavigate={onNavigate}
      leftContent={leftContent}
      graphContent={
        <GraphCanvas
          graphHook={graphHook}
          api={api}
          depth={depth}
          selectedId={selectedNodeId}
          path={pathHighlight}
          physics={physics}
          activity={activity}
          showArchived={showArchived}
          layoutRevision={layoutRevision}
          onNodeClick={handleNodeClick}
          onNodeShiftClick={handleNodeShiftClick}
          onStageClick={handleStageClick}
          focus={focus}
        >
          <CommandBar
            api={api}
            hubs={hubs ?? []}
            onOpenEntity={openNode}
            onFilter={types => setVisibleTypes(new Set(types))}
            onToggle3d={() => { storeProjectorMode('graph'); onNavigate('projector'); }}
            onTracePath={handleTraceCommand}
          />
          <ActivityDrawer feed={activity} getLabel={getNodeLabel} onOpenEntity={openNode} />
        </GraphCanvas>
      }
      rightOpen={rightOpen}
      onRightClose={() => setRightOpen(false)}
      rightContent={
        <div className="flex flex-col gap-4">
          <PathBreadcrumb trace={trace} selectedId={selectedNodeId} onSelect={flyToNode} onClear={clearPath} />
          {inspector}
          {trace.status === 'idle' && selectedNodeId && (
            <p className="text-xs text-gray-500">Shift-click another node to trace the shortest path to it.</p>
          )}
        </div>
      }
    />
  );
}
