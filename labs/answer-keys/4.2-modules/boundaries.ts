/** Reference solution for lab 4.2, exercise 2. */
export interface ImportEdge {
  readonly from: string;
  readonly to: string;
}

export interface ForbiddenDependency {
  readonly from: string;
  readonly to: string;
}

export interface BoundaryRules {
  readonly forbidden?: readonly ForbiddenDependency[];
}

export type Violation =
  | { readonly rule: 'private-import'; readonly from: string; readonly to: string }
  | { readonly rule: 'forbidden-dependency'; readonly from: string; readonly to: string }
  | { readonly rule: 'cycle'; readonly modules: readonly string[] };

type Unit =
  | { readonly kind: 'module'; readonly name: string; readonly publicApi: boolean }
  | { readonly kind: 'shared' }
  | { readonly kind: 'app' }
  | { readonly kind: 'outside' };

const MODULE_FILE = /^src\/modules\/([^/]+)\/(.+)$/;

function unitOf(path: string): Unit {
  const match = MODULE_FILE.exec(path);
  if (match?.[1] !== undefined) return { kind: 'module', name: match[1], publicApi: match[2] === 'index.ts' };
  if (path.startsWith('src/shared/')) return { kind: 'shared' };
  if (path.startsWith('src/')) return { kind: 'app' };
  return { kind: 'outside' }; // packages, node: built-ins, tests, scripts
}

/** '*' stands for any module; 'shared' and module names match themselves. App files never match. */
function matches(pattern: string, unit: Unit): boolean {
  if (unit.kind === 'module') return pattern === '*' || pattern === unit.name;
  return unit.kind === 'shared' && pattern === 'shared';
}

export function checkBoundaries(edges: readonly ImportEdge[], rules: BoundaryRules = {}): Violation[] {
  const forbidden = rules.forbidden ?? [];
  const violations: Violation[] = [];
  const seen = new Set<string>();
  const graph = new Map<string, Set<string>>();

  for (const edge of edges) {
    const id = `${edge.from} -> ${edge.to}`;
    if (seen.has(id)) continue; // `import type` and `import` of one file are one dependency
    seen.add(id);

    const from = unitOf(edge.from);
    const to = unitOf(edge.to);
    if (from.kind === 'outside' || to.kind === 'outside') continue;
    if (from.kind === 'module' && to.kind === 'module' && from.name === to.name) continue;

    if (to.kind === 'module' && !to.publicApi) {
      violations.push({ rule: 'private-import', from: edge.from, to: edge.to });
    }
    if (forbidden.some((rule) => matches(rule.from, from) && matches(rule.to, to))) {
      violations.push({ rule: 'forbidden-dependency', from: edge.from, to: edge.to });
    }
    if (from.kind === 'module' && to.kind === 'module') {
      const targets = graph.get(from.name) ?? new Set<string>();
      targets.add(to.name);
      graph.set(from.name, targets);
    }
  }

  for (const modules of elementaryCycles(graph)) violations.push({ rule: 'cycle', modules });
  return violations;
}

/**
 * Every elementary cycle exactly once. A cycle is found from its alphabetically smallest module,
 * by walking simple paths that only visit larger modules, so no cycle is found twice. Module graphs
 * are small, so enumerating paths is fine.
 */
function elementaryCycles(graph: ReadonlyMap<string, ReadonlySet<string>>): string[][] {
  const cycles: string[][] = [];
  const neighbors = (module: string): string[] => [...(graph.get(module) ?? [])].sort();

  for (const start of [...graph.keys()].sort()) {
    const path = [start];
    const onPath = new Set(path);
    const walk = (module: string): void => {
      for (const next of neighbors(module)) {
        if (next === start) {
          cycles.push([...path, start]);
        } else if (next > start && !onPath.has(next)) {
          path.push(next);
          onPath.add(next);
          walk(next);
          path.pop();
          onPath.delete(next);
        }
      }
    };
    walk(start);
  }
  return cycles;
}
