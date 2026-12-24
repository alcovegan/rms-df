import { posix } from 'node:path';

import { isTestFile } from './file-names.ts';

/** The part of dependency-cruiser's JSON report that is needed here. */
interface Graph {
  readonly modules: readonly {
    readonly source: string;
    readonly dependencies: readonly { readonly resolved: string }[];
  }[];
}

/** Scenarios have rules of their own, and installed packages are not ours. */
const OWN_CODE = /^(apps|packages|scripts|checks)\/(?!.*node_modules\/)/;

function textsIn(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  return typeof value === 'object' && value !== null ? Object.values(value).flatMap(textsIn) : [];
}

/** Files that a package offers to others in `exports`. */
export function findPackageEntries(manifestPath: string, manifestText: string): string[] {
  const { exports } = JSON.parse(manifestText) as { readonly exports?: unknown };
  return textsIn(exports).map((file) => posix.join(posix.dirname(manifestPath), file));
}

/** Everything the files lead to, together with the files themselves. */
function reachableFrom(entries: readonly string[], imports: ReadonlyMap<string, readonly string[]>): ReadonlySet<string> {
  const reached = new Set(entries);
  // A set also visits what is added to it on the way.
  for (const file of reached) for (const target of imports.get(file) ?? []) reached.add(target);
  return reached;
}

/**
 * Helpers of tests that are not named as such, and product code that uses helpers of tests. Files named after tests are
 * taken from `main` when a change is judged, so a mixture would hide an adjusted test or break the product.
 *
 * @param packageEntries They belong to the product, even if nobody else uses them yet.
 */
export function findMisplacedTestCode(graph: unknown, packageEntries: readonly string[]): string[] {
  const modules = (graph as Graph).modules.filter(({ source }) => OWN_CODE.test(source));
  const imports = new Map(
    modules.map(({ source, dependencies }) => [
      source,
      dependencies.map(({ resolved }) => resolved).filter((path) => OWN_CODE.test(path)),
    ]),
  );
  const product = [...imports.keys()].filter((path) => !isTestFile(path));
  const imported = new Set([...imports.values()].flat());
  const usedByProduct = reachableFrom([...packageEntries, ...product.filter((path) => !imported.has(path))], imports);

  return [
    ...product
      .filter((path) => !usedByProduct.has(path))
      .map((path) => `${path}: этим пользуются только тесты. Место таким файлам в test-support/, или имя *.cases.ts`),
    ...product.flatMap((path) =>
      (imports.get(path) ?? []).filter(isTestFile).map((target) => `${path}: код не может использовать файл тестов ${target}`),
    ),
  ];
}
