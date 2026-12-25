/**
 * Exercise 2 (checkpoint 4.2): enforce module boundaries in CI.
 *
 * A modular monolith keeps its modules apart by convention until someone imports
 * `orders/repository.ts` from the payments module "just this once". After a year, nothing can be
 * extracted, because every module reaches into every other. The fix is a check that fails the
 * build. In the project, a small script lists the import edges of `src/` and calls this function.
 *
 * Input: import edges as POSIX paths relative to the project root, already resolved
 * ({ from: 'src/modules/orders/service.ts', to: 'src/modules/catalog/index.ts' }), or a bare
 * package name as `to` ('pg', 'node:crypto'). Where a file belongs:
 * - `src/modules/<module>/<any path>` is in that module. Its public API is exactly
 *   `src/modules/<module>/index.ts`.
 * - `src/shared/<any path>` is shared code.
 * - any other file under `src/` (like `src/app.ts`, the composition root) is an app file.
 * - Edges whose `from` or `to` is outside `src/` (packages, built-ins, tests) are ignored.
 *
 * TODO: implement `checkBoundaries` to return every violation (order doesn't matter):
 * - `private-import`: a file outside module M imports a file of M other than its index.ts.
 *   Imports inside one module are always fine.
 * - `forbidden-dependency`: the edge matches a `rules.forbidden` entry. In a rule, a module name or
 *   'shared' matches itself and '*' matches any module (not shared code, not app files). An edge
 *   can be both a private import and a forbidden dependency: report both.
 * - `cycle`: module-level cycles, through any import (public or private) from one module to
 *   another. Report every elementary cycle once, as the list of modules in import direction,
 *   starting and ending with its alphabetically first module: ['cart', 'orders', 'cart'].
 * - The same file edge listed twice counts once.
 *
 * Docs: https://shopify.engineering/deconstructing-monolith-designing-software-maximizes-developer-productivity,
 * https://github.com/sverweij/dependency-cruiser (a tool that does this for real projects)
 */
import { todo } from '../../todo.ts';

export interface ImportEdge {
  readonly from: string;
  readonly to: string;
}

export interface ForbiddenDependency {
  /** A module name, 'shared', or '*' for any module. */
  readonly from: string;
  /** A module name, 'shared', or '*' for any module. */
  readonly to: string;
}

export interface BoundaryRules {
  readonly forbidden?: readonly ForbiddenDependency[];
}

export type Violation =
  | { readonly rule: 'private-import'; readonly from: string; readonly to: string }
  | { readonly rule: 'forbidden-dependency'; readonly from: string; readonly to: string }
  | { readonly rule: 'cycle'; readonly modules: readonly string[] };

export function checkBoundaries(edges: readonly ImportEdge[], rules: BoundaryRules = {}): Violation[] {
  return todo('4.2', 'checkBoundaries', edges, rules);
}
