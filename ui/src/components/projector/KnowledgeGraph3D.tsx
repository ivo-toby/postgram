import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import { Html, Line } from '@react-three/drei';
import * as THREE from 'three';
import { pairKey, type PathHighlight } from '../../lib/graphPath.ts';
import {
  EDGE_COLOR, FOCUS_EDGE_COLOR, GRAPH_BACKGROUND, mixColors, PATH_COLOR, PULSE_MS, pulseStrength,
} from '../../lib/graphStyle.ts';

/** Shading darkens dimmed nodes further, so this is milder than in 2D. */
const dimColor = (color: string) => mixColors(GRAPH_BACKGROUND, color, 0.35);

export type Node3D = {
  id: string;
  title: string;
  color: string;
  radius: number;
  position: THREE.Vector3;
};

export type Edge3D = { id: string; source: string; target: string };

type Props = {
  nodes: Node3D[];
  edges: Edge3D[];
  /** Nodes that keep a floating label, best connected first. */
  hubIds: string[];
  selectedId: string | null;
  hoveredId: string | null;
  path: PathHighlight | null;
  onHover: (id: string | null) => void;
};

export default function KnowledgeGraph3D({ nodes, edges, hubIds, selectedId, hoveredId, path, onHover }: Props) {
  const byId = useMemo(() => new Map(nodes.map(node => [node.id, node])), [nodes]);

  /** Null when nothing is highlighted, so everything is lit. */
  const lit = useMemo(() => {
    if (path) return path.nodes;
    if (!selectedId || !byId.has(selectedId)) return null;
    const ids = new Set([selectedId]);
    for (const edge of edges) {
      if (edge.source === selectedId) ids.add(edge.target);
      if (edge.target === selectedId) ids.add(edge.source);
    }
    return ids;
  }, [path, selectedId, byId, edges]);

  const labelIds = useMemo(() => {
    const ids = new Set(hubIds.filter(id => !lit || lit.has(id)));
    path?.nodes.forEach(id => ids.add(id));
    if (selectedId) ids.add(selectedId);
    if (hoveredId) ids.add(hoveredId);
    return [...ids];
  }, [hubIds, lit, path, selectedId, hoveredId]);

  return (
    <>
      <directionalLight position={[10, 20, 15]} intensity={1.6} />
      {/* The instance count is fixed at creation, hence the key. */}
      <Nodes key={nodes.length} nodes={nodes} lit={lit} isPath={path !== null} onHover={onHover} />
      <Edges edges={edges} byId={byId} selectedId={selectedId} path={path} />
      {labelIds.map(id => {
        const node = byId.get(id);
        return node && (
          <Html
            key={id}
            position={[node.position.x, node.position.y + node.radius, node.position.z]}
            center
            zIndexRange={[5, 0]}
            style={{ pointerEvents: 'none' }}
          >
            <span
              className={`block max-w-56 -translate-y-3 truncate whitespace-nowrap text-xs [text-shadow:0_0_3px_#030712,0_0_6px_#030712] ${
                id === selectedId || id === hoveredId || path?.nodes.has(id) ? 'text-white' : 'text-gray-200'
              }`}
            >
              {node.title}
            </span>
          </Html>
        );
      })}
    </>
  );
}

function Nodes({ nodes, lit, isPath, onHover }: {
  nodes: Node3D[];
  lit: Set<string> | null;
  isPath: boolean;
  onHover: (id: string | null) => void;
}) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const gl = useThree(state => state.gl);

  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const matrix = new THREE.Matrix4();
    nodes.forEach((node, index) => {
      matrix.makeScale(node.radius, node.radius, node.radius).setPosition(node.position);
      mesh.setMatrixAt(index, matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
    // Raycasting tests this sphere first and does not refresh it by itself.
    mesh.computeBoundingSphere();
    mesh.userData['nodeIds'] = nodes.map(node => node.id);
  }, [nodes]);

  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const color = new THREE.Color();
    nodes.forEach((node, index) => {
      const isLit = !lit || lit.has(node.id);
      mesh.setColorAt(index, color.set(!isLit ? dimColor(node.color) : isPath ? PATH_COLOR : node.color));
    });
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }, [nodes, lit, isPath]);

  return (
    <instancedMesh
      ref={ref}
      args={[undefined, undefined, nodes.length]}
      onPointerMove={(event: ThreeEvent<PointerEvent>) => {
        event.stopPropagation();
        const node = event.instanceId === undefined ? undefined : nodes[event.instanceId];
        if (!node) return;
        onHover(node.id);
        gl.domElement.style.cursor = 'pointer';
      }}
      onPointerOut={() => {
        onHover(null);
        gl.domElement.style.cursor = '';
      }}
    >
      <sphereGeometry args={[1, 16, 12]} />
      <meshLambertMaterial />
    </instancedMesh>
  );
}

function Edges({ edges, byId, selectedId, path }: {
  edges: Edge3D[];
  byId: Map<string, Node3D>;
  selectedId: string | null;
  path: PathHighlight | null;
}) {
  const { geometry, pathPoints } = useMemo(() => {
    const points: number[] = [];
    const colors: number[] = [];
    const onPath = new Map<string, [THREE.Vector3, THREE.Vector3]>();
    const base = new THREE.Color(EDGE_COLOR);
    const focus = new THREE.Color(FOCUS_EDGE_COLOR);
    const dim = new THREE.Color(dimColor(EDGE_COLOR));
    const highlighting = path !== null || (selectedId !== null && byId.has(selectedId));
    for (const { source, target } of edges) {
      const a = byId.get(source)?.position;
      const b = byId.get(target)?.position;
      if (!a || !b) continue;
      const key = pairKey(source, target);
      if (path?.pairs.has(key)) {
        onPath.set(key, [a, b]);
        continue;
      }
      const isFocus = !path && (source === selectedId || target === selectedId);
      const color = isFocus ? focus : highlighting ? dim : base;
      points.push(a.x, a.y, a.z, b.x, b.y, b.z);
      colors.push(color.r, color.g, color.b, color.r, color.g, color.b);
    }
    const built = new THREE.BufferGeometry();
    built.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
    built.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    return { geometry: built, pathPoints: [...onPath.values()].flat() };
  }, [edges, byId, selectedId, path]);

  useEffect(() => () => geometry.dispose(), [geometry]);

  return (
    <>
      <lineSegments geometry={geometry} raycast={() => null}>
        <lineBasicMaterial vertexColors />
      </lineSegments>
      {pathPoints.length > 0 && (
        <Line points={pathPoints} segments color={PATH_COLOR} lineWidth={4} raycast={() => null} />
      )}
    </>
  );
}

/** A shell that beats around a node for as long as its pulse lasts. */
export function Pulse3D({ position, radius, startedAt }: {
  position: THREE.Vector3;
  radius: number;
  startedAt: number;
}) {
  const ref = useRef<THREE.Mesh>(null);
  const still = useMemo(prefersReducedMotion, []);
  useFrame(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const age = performance.now() - startedAt;
    const strength = still ? (age < PULSE_MS ? 0.6 : 0) : pulseStrength(age);
    mesh.visible = strength > 0;
    mesh.scale.setScalar(radius * (1.3 + strength * 1.2));
    (mesh.material as THREE.MeshBasicMaterial).opacity = strength * 0.55;
  });
  return (
    <mesh ref={ref} position={position} raycast={() => null}>
      <sphereGeometry args={[1, 24, 16]} />
      <meshBasicMaterial color="#FFFFFF" transparent opacity={0} depthWrite={false} />
    </mesh>
  );
}

function prefersReducedMotion(): boolean {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
}

type Controls = THREE.EventDispatcher<{ start: object }> & { target: THREE.Vector3; update: () => void };

const FOCUS_DISTANCE = 14;

/**
 * Frames the whole graph once, then flies to each requested node. It follows
 * the node if the layout moves it, until the user takes over the camera.
 */
export function CameraRig({ focus, positions }: {
  focus: { id: string } | null;
  positions: Map<string, THREE.Vector3>;
}) {
  const camera = useThree(state => state.camera);
  const controls = useThree(state => state.controls) as Controls | null;
  const goalRef = useRef<{ target: THREE.Vector3; distance: number } | null>(null);
  const dismissedRef = useRef<{ id: string } | null>(null);
  const framedRef = useRef(false);

  useEffect(() => {
    if (!controls) return;
    const onStart = () => {
      goalRef.current = null;
      dismissedRef.current = focusRef.current;
    };
    controls.addEventListener('start', onStart);
    return () => controls.removeEventListener('start', onStart);
  }, [controls]);

  const focusRef = useRef(focus);
  useEffect(() => {
    focusRef.current = focus;
    if (positions.size === 0) return;
    const at = focus && focus !== dismissedRef.current ? positions.get(focus.id) : undefined;
    if (at) {
      goalRef.current = { target: at.clone(), distance: FOCUS_DISTANCE };
      framedRef.current = true;
    } else if (!framedRef.current) {
      framedRef.current = true;
      const sphere = new THREE.Box3().setFromPoints([...positions.values()]).getBoundingSphere(new THREE.Sphere());
      goalRef.current = { target: sphere.center, distance: Math.max(FOCUS_DISTANCE, sphere.radius * 1.5) };
    }
  }, [focus, positions]);

  useFrame((_, delta) => {
    const goal = goalRef.current;
    if (!goal || !controls) return;
    const step = prefersReducedMotion() ? 1 : 1 - Math.exp(-delta * 5);
    const direction = camera.position.clone().sub(controls.target).normalize();
    const end = goal.target.clone().addScaledVector(direction, goal.distance);
    controls.target.lerp(goal.target, step);
    camera.position.lerp(end, step);
    controls.update();
    if (camera.position.distanceTo(end) < 0.02) goalRef.current = null;
  });

  return null;
}
