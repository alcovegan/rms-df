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
      to: { path: ['^(apps|scripts)/', '^@rms/(server|web|training-)'] },
    },
    {
      name: 'programs-do-not-import-each-other',
      comment: 'Programs talk over the network only.',
      severity: 'error',
      from: { path: '^apps/([^/]+)/' },
      to: { path: ['^apps/', '^@rms/(server|web|training-)'], pathNot: '^apps/$1/' },
    },
    {
      name: 'training-programs-are-strangers',
      comment: 'They stand for the systems of others. With shared code a shared mistake would stay unnoticed, docs/adr/0006.',
      severity: 'error',
      from: { path: '^apps/(training-[^/]+)/' },
      to: { path: ['^(apps|packages|scripts|scenarios|checks)/', '^@rms/'], pathNot: '^apps/$1/' },
    },
    {
      name: 'product-does-not-use-its-tools',
      severity: 'error',
      from: { path: '^(apps|packages)/' },
      to: { path: '^(scripts|scenarios|checks)/' },
    },
    {
      name: 'scripts-use-only-the-server',
      severity: 'error',
      from: { path: '^scripts/' },
      to: { path: ['^(apps|packages|scenarios|checks)/', '^@rms/'], pathNot: '^apps/server/' },
    },
    {
      name: 'scenarios-know-no-code',
      comment: 'They look at the running system from outside.',
      severity: 'error',
      from: { path: '^scenarios/' },
      to: { path: ['^(apps|packages|scripts|checks)/', '^@rms/'] },
    },
    {
      name: 'checks-use-only-the-rules-of-calculation',
      comment: 'The hidden numbers need them. Everything else is judged from outside.',
      severity: 'error',
      from: { path: '^checks/' },
      to: { path: ['^(apps|scripts|scenarios)/', '^@rms/(?!domain)'] },
    },
    {
      name: 'only-main-knows-iiko',
      comment:
        'Everything that knows iiko is in one module, docs/adr/0006. The rest of the server, src/till first of all, speaks the words of GLOSSARY.md.',
      severity: 'error',
      from: { pathNot: ['^apps/server/src/iiko/', '^apps/server/src/main\\.ts$'] },
      to: { path: '^apps/server/src/iiko/' },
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
    exclude: { path: '^(dist-types|(apps|packages)/[^/]+/dist(-types)?)/' },
    // Imports of types count as well.
    tsPreCompilationDeps: true,
    tsConfig: { fileName: 'tsconfig.depcruise.json' },
    enhancedResolveOptions: {
      exportsFields: ['exports'],
      conditionNames: ['import', 'node', 'default', 'types'],
    },
  },
};
