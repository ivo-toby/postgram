export const ENTITY_COLORS: Record<string, string> = {
  document: '#3B82F6',
  memory: '#8B5CF6',
  person: '#F97316',
  project: '#22C55E',
  task: '#EAB308',
  interaction: '#14B8A6',
  default: '#6B7280',
};

const BASE_SIZES: Record<string, number> = {
  project: 8,
  document: 6,
  person: 6,
};
const DEFAULT_BASE_SIZE = 5;
const MAX_SIZE = 18;

export function getNodeColor(type: string): string {
  return ENTITY_COLORS[type] ?? ENTITY_COLORS['default'];
}

/** Grows logarithmically with degree, so hubs stand out without dominating. */
export function getNodeSize(type: string, degree: number): number {
  const base = BASE_SIZES[type] ?? DEFAULT_BASE_SIZE;
  return Math.min(base + Math.log2(1 + degree) * 1.3, MAX_SIZE);
}

export function getNodeOpacity(enrichmentStatus: string | null): number {
  return enrichmentStatus === 'pending' ? 0.6 : 1.0;
}
