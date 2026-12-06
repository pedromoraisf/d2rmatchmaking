// Architecture sensor (ADR 004). Runs on edit (Claude Code PostToolUse hook), pre-commit and CI.
// Layer rules per module: domain → application → adapters, and one composition root per provider (main).
// Any change that relaxes a rule here is an escalation (see .claude/skills/d2rmm-phase-runner).
const TESTS = '\\.(test|spec)\\.[cm]?[jt]sx?$|/__tests__/|/test/';
const API = '^apps/api/src';

/** @type {import('dependency-cruiser').IConfiguration} */
module.exports = {
  forbidden: [
    {
      name: 'domain-is-pure',
      comment:
        'Domain imports only its own domain and the shared kernel. No I/O, no frameworks, no node builtins.',
      severity: 'error',
      from: { path: `${API}/modules/[^/]+/domain`, pathNot: TESTS },
      to: { pathNot: [`${API}/modules/[^/]+/domain`, `${API}/shared-kernel`] },
    },
    {
      name: 'application-no-adapters',
      comment: 'Application talks to the world through ports only.',
      severity: 'error',
      from: { path: `${API}/modules/[^/]+/application`, pathNot: TESTS },
      to: {
        path: [
          '/adapters/',
          `${API}/main`,
          'node_modules/(fastify|kysely|pg|@opentelemetry/(sdk-|exporter-|resources|instrumentation-))',
          // The telemetry entries that carry the SDK (OBS-41); the root entry stays importable (the rule below polices it).
          '^packages/telemetry/src/(node-sdk|web-sdk|tracing-fetcher|sdk/)',
        ],
      },
    },
    {
      name: 'telemetry-root-has-no-sdk',
      comment:
        'The telemetry root entry (index, attributes, redact-attributes, trace-context, instrument-names) imports no SDK package, so a consumer of @d2rmm/telemetry stays free of the SDK (OBS-22).',
      severity: 'error',
      from: {
        path: '^packages/telemetry/src/(index|attributes|redact-attributes|trace-context|instrument-names)\\.ts$',
      },
      to: { path: 'node_modules/@opentelemetry/(sdk-|exporter-|resources)' },
    },
    {
      name: 'no-cross-module-internals',
      comment: 'Modules talk through the public port (modules/<m>/index.ts) or events, never internals.',
      severity: 'error',
      from: { path: `${API}/modules/([^/]+)/` },
      to: {
        path: `${API}/modules/([^/]+)/(domain|application|adapters)/`,
        pathNot: `${API}/modules/$1/`,
      },
    },
    {
      name: 'shared-kernel-is-leaf',
      comment: 'The shared kernel never depends on modules or composition.',
      severity: 'error',
      from: { path: `${API}/shared-kernel`, pathNot: TESTS },
      to: { path: [`${API}/modules`, `${API}/main`, `${API}/platform`] },
    },
    {
      name: 'platform-is-adapter',
      comment:
        'Modules never import the platform. Platform adapters are reached through module ports or events.',
      severity: 'error',
      from: { path: `${API}/modules/` },
      to: { path: `${API}/platform/` },
    },
    {
      name: 'platform-uses-public-ports',
      comment: 'Platform reaches a module only through its public index.ts port, never its internal layers.',
      severity: 'error',
      from: { path: `${API}/platform/` },
      to: { path: `${API}/modules/[^/]+/(domain|application|adapters)/` },
    },
    {
      name: 'render-no-test-controls',
      comment: 'The Render composition root never imports the test controls (AD-045).',
      severity: 'error',
      from: { path: `${API}/main/render\\.ts$` },
      to: { path: `${API}/main/test-controls\\.ts$` },
    },
    {
      name: 'nobody-imports-main',
      comment: 'main/ is the composition root (the only provider-aware layer). Nothing imports it.',
      severity: 'error',
      from: { pathNot: `${API}/main` },
      to: { path: `${API}/main` },
    },
    {
      name: 'contracts-are-leaf',
      comment:
        'packages/contracts is consumed by api, web and (as JSON Schema) the Rust agent; it imports nothing internal.',
      severity: 'error',
      from: { path: '^packages/contracts/src', pathNot: TESTS },
      to: { path: '^(apps|packages/(telemetry|config))/' },
    },
    {
      name: 'design-system-is-leaf',
      comment:
        'packages/design-system is consumed by the site and the agent window (ADR 041); it imports nothing from apps/ or another workspace package.',
      severity: 'error',
      // Only a tooling config at the package root (its eslint.config.mjs) may extend the repository's shared presets: the
      // code, the stories, the tests and .storybook may not reach apps/ or another workspace package.
      from: {
        path: '^packages/design-system/',
        pathNot: '^packages/design-system/[^/]+\\.config\\.[cm]?[jt]s$',
      },
      to: { path: '^(apps|packages/(?!design-system/))' },
    },
    {
      name: 'apps-do-not-import-each-other',
      severity: 'error',
      from: { path: '^apps/([^/]+)/' },
      to: { path: '^apps/([^/]+)/', pathNot: '^apps/$1/' },
    },
    {
      name: 'web-features-isolated',
      comment: 'Web: features/<ctx> may use shared/ and its own folder; app/ composes.',
      severity: 'error',
      from: { path: '^apps/web/src/features/([^/]+)/' },
      to: { path: '^apps/web/src/(features/([^/]+)/|app/)', pathNot: '^apps/web/src/features/$1/' },
    },
    {
      name: 'acceptance-is-black-box',
      comment:
        'Acceptance tests (ADR 023) drive the system through HTTP, SSE and the browser only. Contracts are allowed.',
      severity: 'error',
      from: { path: '^tests/acceptance/' },
      to: { path: ['^apps/', '^packages/(telemetry|config)/'] },
    },
    {
      name: 'no-circular',
      severity: 'error',
      from: {},
      to: { circular: true },
    },
    {
      name: 'no-orphans',
      severity: 'warn',
      from: {
        orphan: true,
        pathNot: [
          TESTS,
          '\\.d\\.ts$',
          '(^|/)(eslint|vite|vitest|stryker|playwright|tsup)\\.config\\.',
          '^scripts/',
          '^\\.claude/',
        ],
      },
      to: {},
    },
    {
      name: 'not-to-unresolvable',
      severity: 'error',
      from: {},
      to: { couldNotResolve: true },
    },
    {
      name: 'no-dev-deps-in-runtime',
      severity: 'error',
      from: { path: '^(apps|packages)/[^/]+/src', pathNot: TESTS },
      to: { dependencyTypes: ['npm-dev'], dependencyTypesNot: ['type-only'] },
    },
  ],
  options: {
    doNotFollow: { path: 'node_modules' },
    exclude: {
      path: [
        '(^|/)(dist|coverage|target|reports|storybook-static|\\.features-gen)/',
        '\\.claude/skills/tlc-spec-driven/',
      ],
    },
    tsPreCompilationDeps: true,
    combinedDependencies: true,
    tsConfig: { fileName: 'tsconfig.base.json' },
    enhancedResolveOptions: {
      exportsFields: ['exports'],
      conditionNames: ['import', 'require', 'node', 'default', 'types'],
      extensions: ['.ts', '.tsx', '.js', '.mjs', '.cjs', '.json'],
    },
    reporterOptions: { text: { highlightFocused: true } },
  },
};
