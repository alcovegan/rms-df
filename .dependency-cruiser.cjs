/**
 * Boundaries from docs/architecture.md. Run: pnpm boundaries
 * @type {import('dependency-cruiser').IConfiguration}
 */
module.exports = {
  forbidden: [
    {
      name: 'domain-is-pure',
      comment: 'The rules of calculation know nothing about the database, the network, the interface or Node.',
      severity: 'error',
      from: { path: '^packages/domain/src/', pathNot: '\\.test\\.ts$' },
      to: { pathNot: ['^packages/domain/src/', '(^|/)node_modules/decimal\\.js/'] },
    },
    {
      name: 'packages-do-not-know-programs',
      severity: 'error',
      from: { path: '^packages/' },
      to: { path: ['^(apps|scripts)/', '^@rms/(server|web)'] },
    },
    {
      name: 'programs-do-not-import-each-other',
      comment: 'Programs talk over the network only.',
      severity: 'error',
      from: { path: '^apps/([^/]+)/' },
      to: { path: ['^apps/', '^@rms/(server|web)'], pathNot: '^apps/$1/' },
    },
    {
      name: 'nobody-imports-scripts',
      severity: 'error',
      from: { path: '^(apps|packages)/' },
      to: { path: '^scripts/' },
    },
    {
      name: 'interface-blocks-know-no-screens',
      comment: 'Blocks of shadcn/ui are used by all screens and must not depend on one of them.',
      severity: 'error',
      from: { path: '^apps/web/src/(components/ui|lib)/' },
      to: { path: '^apps/web/src/', pathNot: '^apps/web/src/(components/ui|lib)/' },
    },
    { name: 'no-circular', severity: 'error', from: {}, to: { circular: true } },
    { name: 'no-unresolvable', severity: 'error', from: {}, to: { couldNotResolve: true } },
  ],
  options: {
    doNotFollow: { path: 'node_modules' },
    exclude: { path: '(^|/)(dist|dist-types)/' },
    // Imports of types count as well.
    tsPreCompilationDeps: true,
    tsConfig: { fileName: 'tsconfig.depcruise.json' },
    enhancedResolveOptions: {
      exportsFields: ['exports'],
      conditionNames: ['import', 'node', 'default', 'types'],
    },
  },
};
