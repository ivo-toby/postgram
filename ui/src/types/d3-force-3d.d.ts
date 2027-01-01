/** The part of d3-force-3d this app uses; the package ships no types. */
declare module 'd3-force-3d' {
  export type SimulationNode = { x?: number; y?: number; z?: number };
  export type Force = object;

  export interface Simulation<N extends SimulationNode> {
    force(name: string, force: Force): this;
    alpha(value: number): this;
    alphaDecay(value: number): this;
    stop(): this;
    tick(iterations?: number): this;
    nodes(): N[];
  }

  export interface LinkForce<N, L> extends Force {
    id(id: (node: N) => string): LinkForce<N, L>;
    distance(distance: number): LinkForce<N, L>;
  }

  export interface ManyBodyForce extends Force {
    strength(strength: number): ManyBodyForce;
    distanceMax(distance: number): ManyBodyForce;
  }

  export interface AxisForce extends Force {
    strength(strength: number): AxisForce;
  }

  export function forceSimulation<N extends SimulationNode>(nodes: N[], dimensions: 1 | 2 | 3): Simulation<N>;
  export function forceLink<N extends SimulationNode, L>(links: L[]): LinkForce<N, L>;
  export function forceManyBody(): ManyBodyForce;
  export function forceX(x?: number): AxisForce;
  export function forceY(y?: number): AxisForce;
  export function forceZ(z?: number): AxisForce;
}
