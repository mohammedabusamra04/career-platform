/** @type {import('dependency-cruiser').IConfiguration} */
module.exports = {
  forbidden: [
    {
      name: 'forbid-prisma-outside-repositories',
      severity: 'error',
      comment:
        '@prisma/client and prisma.service imports are forbidden outside repositories/ and shared/database/ (excluding CLI scripts, testing seeders, and server.ts bootstrap).',
      from: {
        path: '^src',
        pathNot:
          '^src/(?:modules/[^/]+/repositories/|shared/database/|scripts/|testing/|server\\.ts$)',
      },
      to: {
        path: '(?:@prisma/client|\\.prisma/client|shared/database/prisma\\.service)',
      },
    },
    {
      name: 'no-circular',
      severity: 'error',
      comment: 'Circular dependencies between modules in src/ are forbidden.',
      from: {
        path: '^src',
      },
      to: {
        circular: true,
      },
    },
  ],
  options: {
    doNotFollow: {
      path: ['node_modules'],
    },
    tsPreCompilationDeps: true,
    tsConfig: {
      fileName: 'tsconfig.json',
    },
    enhancedResolveOptions: {
      exportsFields: ['exports'],
      conditionNames: ['import', 'require', 'node', 'default'],
      mainFields: ['module', 'main', 'types', 'typings'],
    },
    reporterOptions: {
      text: {
        highlightFocused: true,
      },
    },
  },
};
