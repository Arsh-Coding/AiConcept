import { describe, expect, it } from 'vitest';
import { checkBoundaries, type ImportEdge, type Violation } from '#impl/4.2-modules/boundaries.ts';

const edge = (from: string, to: string): ImportEdge => ({ from, to });

/** Order doesn't matter, so compare sorted copies. */
const sorted = (violations: readonly Violation[]): string[] =>
  violations.map((violation) => JSON.stringify(violation)).sort();

const expectViolations = (actual: readonly Violation[], expected: readonly Violation[]): void => {
  expect(sorted(actual)).toEqual(sorted(expected));
};

describe('2. module boundaries', () => {
  it('allows imports inside a module and of another module through its index.ts', () => {
    const edges = [
      edge('src/modules/orders/service.ts', 'src/modules/orders/repository.ts'),
      edge('src/modules/orders/routes.ts', 'src/modules/orders/domain/order.ts'),
      edge('src/modules/orders/service.ts', 'src/modules/catalog/index.ts'),
      edge('src/modules/catalog/index.ts', 'src/modules/catalog/service.ts'),
    ];
    expect(checkBoundaries(edges)).toEqual([]);
  });

  it("reports an import of another module's internal file", () => {
    const edges = [
      edge('src/modules/orders/service.ts', 'src/modules/inventory/repository.ts'),
      edge('src/modules/orders/service.ts', 'src/modules/catalog/domain/product.ts'),
    ];
    expectViolations(checkBoundaries(edges), [
      {
        rule: 'private-import',
        from: 'src/modules/orders/service.ts',
        to: 'src/modules/inventory/repository.ts',
      },
      {
        rule: 'private-import',
        from: 'src/modules/orders/service.ts',
        to: 'src/modules/catalog/domain/product.ts',
      },
    ]);
  });

  it("treats an index.ts that re-exports another module's internals as a private import too", () => {
    const edges = [edge('src/modules/orders/index.ts', 'src/modules/payments/fakepay-client.ts')];
    expectViolations(checkBoundaries(edges), [
      {
        rule: 'private-import',
        from: 'src/modules/orders/index.ts',
        to: 'src/modules/payments/fakepay-client.ts',
      },
    ]);
  });

  it('holds app files (the composition root) to public APIs as well', () => {
    const edges = [
      edge('src/app.ts', 'src/modules/orders/index.ts'),
      edge('src/app.ts', 'src/modules/orders/routes.ts'),
      edge('src/app.ts', 'src/config.ts'),
    ];
    expectViolations(checkBoundaries(edges), [
      { rule: 'private-import', from: 'src/app.ts', to: 'src/modules/orders/routes.ts' },
    ]);
  });

  it('lets anything import shared code', () => {
    const edges = [
      edge('src/modules/orders/service.ts', 'src/shared/money.ts'),
      edge('src/app.ts', 'src/shared/errors.ts'),
      edge('src/shared/errors.ts', 'src/shared/problem.ts'),
    ];
    expect(checkBoundaries(edges)).toEqual([]);
  });

  it('ignores packages, built-ins and files outside src/', () => {
    const edges = [
      edge('src/modules/orders/service.ts', 'pg'),
      edge('src/modules/orders/service.ts', 'node:crypto'),
      edge('tests/orders.test.ts', 'src/modules/orders/service.ts'),
    ];
    expect(checkBoundaries(edges)).toEqual([]);
  });

  it('treats a file directly in src/modules/ as an app file, not a module', () => {
    expect(checkBoundaries([edge('src/modules/registry.ts', 'src/modules/orders/index.ts')])).toEqual([]);
  });

  it('reports dependencies on the deny list, with * for any module', () => {
    const rules = {
      forbidden: [
        { from: 'shared', to: '*' },
        { from: 'catalog', to: 'orders' },
      ],
    };
    const edges = [
      edge('src/shared/money.ts', 'src/modules/orders/index.ts'),
      edge('src/modules/catalog/service.ts', 'src/modules/orders/index.ts'),
      edge('src/modules/orders/service.ts', 'src/modules/inventory/index.ts'),
      edge('src/modules/cart/service.ts', 'src/modules/orders/index.ts'),
    ];
    expectViolations(checkBoundaries(edges, rules), [
      { rule: 'forbidden-dependency', from: 'src/shared/money.ts', to: 'src/modules/orders/index.ts' },
      {
        rule: 'forbidden-dependency',
        from: 'src/modules/catalog/service.ts',
        to: 'src/modules/orders/index.ts',
      },
    ]);
  });

  it('matches * against modules only, never shared code', () => {
    const rules = { forbidden: [{ from: '*', to: '*' }] };
    const edges = [
      edge('src/modules/orders/service.ts', 'src/shared/db.ts'),
      edge('src/modules/orders/service.ts', 'src/modules/orders/repository.ts'),
      edge('src/modules/orders/service.ts', 'src/modules/payments/index.ts'),
    ];
    expectViolations(checkBoundaries(edges, rules), [
      {
        rule: 'forbidden-dependency',
        from: 'src/modules/orders/service.ts',
        to: 'src/modules/payments/index.ts',
      },
    ]);
  });

  it('reports both rules when a forbidden dependency is also a private import', () => {
    const rules = { forbidden: [{ from: 'notifications', to: 'payments' }] };
    const edges = [edge('src/modules/notifications/worker.ts', 'src/modules/payments/repository.ts')];
    expectViolations(checkBoundaries(edges, rules), [
      {
        rule: 'private-import',
        from: 'src/modules/notifications/worker.ts',
        to: 'src/modules/payments/repository.ts',
      },
      {
        rule: 'forbidden-dependency',
        from: 'src/modules/notifications/worker.ts',
        to: 'src/modules/payments/repository.ts',
      },
    ]);
  });

  it('reports the same file edge once even if it appears twice', () => {
    const edges = [
      edge('src/modules/orders/service.ts', 'src/modules/inventory/repository.ts'),
      edge('src/modules/orders/service.ts', 'src/modules/inventory/repository.ts'),
    ];
    expect(checkBoundaries(edges)).toHaveLength(1);
  });

  it('reports a two-module cycle once, starting at the alphabetically first module', () => {
    const edges = [
      edge('src/modules/orders/service.ts', 'src/modules/cart/index.ts'),
      edge('src/modules/cart/service.ts', 'src/modules/orders/index.ts'),
    ];
    expect(checkBoundaries(edges)).toEqual([{ rule: 'cycle', modules: ['cart', 'orders', 'cart'] }]);
  });

  it('follows the import direction around a longer cycle', () => {
    const edges = [
      edge('src/modules/orders/saga.ts', 'src/modules/payments/index.ts'),
      edge('src/modules/payments/service.ts', 'src/modules/inventory/index.ts'),
      edge('src/modules/inventory/service.ts', 'src/modules/orders/index.ts'),
    ];
    expect(checkBoundaries(edges)).toEqual([
      { rule: 'cycle', modules: ['inventory', 'orders', 'payments', 'inventory'] },
    ]);
  });

  it('finds every cycle, including ones that share modules', () => {
    // orders -> payments -> inventory -> orders, and orders -> inventory -> orders
    const edges = [
      edge('src/modules/orders/a.ts', 'src/modules/payments/index.ts'),
      edge('src/modules/payments/a.ts', 'src/modules/inventory/index.ts'),
      edge('src/modules/inventory/a.ts', 'src/modules/orders/index.ts'),
      edge('src/modules/orders/b.ts', 'src/modules/inventory/index.ts'),
      edge('src/modules/catalog/a.ts', 'src/modules/orders/index.ts'),
    ];
    expectViolations(checkBoundaries(edges), [
      { rule: 'cycle', modules: ['inventory', 'orders', 'inventory'] },
      { rule: 'cycle', modules: ['inventory', 'orders', 'payments', 'inventory'] },
    ]);
  });

  it('counts private imports as dependencies when looking for cycles', () => {
    const edges = [
      edge('src/modules/orders/service.ts', 'src/modules/payments/repository.ts'),
      edge('src/modules/payments/service.ts', 'src/modules/orders/index.ts'),
    ];
    const cycles = checkBoundaries(edges).filter((violation) => violation.rule === 'cycle');
    expect(cycles).toEqual([{ rule: 'cycle', modules: ['orders', 'payments', 'orders'] }]);
  });

  it('finds no cycle in a diamond, and ignores shared and app files', () => {
    const edges = [
      edge('src/modules/orders/a.ts', 'src/modules/cart/index.ts'),
      edge('src/modules/orders/a.ts', 'src/modules/inventory/index.ts'),
      edge('src/modules/cart/a.ts', 'src/modules/catalog/index.ts'),
      edge('src/modules/inventory/a.ts', 'src/modules/catalog/index.ts'),
      edge('src/modules/catalog/a.ts', 'src/shared/db.ts'),
      edge('src/shared/db.ts', 'src/app.ts'),
      edge('src/app.ts', 'src/modules/orders/index.ts'),
    ];
    expect(checkBoundaries(edges)).toEqual([]);
  });
});
