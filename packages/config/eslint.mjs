// Shared ESLint flat config (ADR 001). The root eslint.config.mjs re-exports it; every rule is the one the repository
// has always enforced. Globs in `files` stay relative to the root config that loads this file.
import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import prettier from 'eslint-config-prettier';
import globals from 'globals';
import i18next from 'eslint-plugin-i18next';
import n from 'eslint-plugin-n';

export default tseslint.config(
  {
    ignores: [
      '**/node_modules/**',
      '**/dist/**',
      '**/coverage/**',
      '**/target/**',
      '**/reports/**',
      '.claude/skills/tlc-spec-driven/**',
      'apps/agent/src-tauri/**',
      '.claude/worktrees/**',
      '**/.features-gen/**',
      '**/.stryker-tmp/**',
      '**/.turbo/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.strict,
  {
    languageOptions: { globals: { ...globals.node } },
    rules: {
      'no-console': ['error', { allow: ['warn', 'error'] }],
      eqeqeq: ['error', 'always'],
      'no-restricted-syntax': [
        'error',
        { selector: 'TSEnumDeclaration', message: 'Use a union of string literals instead of enum.' },
      ],
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/consistent-type-imports': 'error',
    },
  },
  {
    // Harness scripts and hooks are plain Node ESM and talk to the terminal.
    files: ['scripts/**/*.mjs', '.claude/hooks/**/*.mjs'],
    rules: { 'no-console': 'off' },
  },
  {
    // Only the composition roots read the environment (main/config.ts); the rest of the API takes config through ports.
    files: ['apps/api/src/**/*.ts'],
    ignores: ['apps/api/src/main/**'],
    plugins: { n },
    rules: { 'n/no-process-env': 'error' },
  },
  {
    // The telemetry package takes every setting as an argument (OBS-39): the composition roots read the environment.
    files: ['packages/telemetry/src/**/*.ts'],
    plugins: { n },
    rules: { 'n/no-process-env': 'error' },
  },
  {
    // Weak randomness is never used in the API: RandomSource and IdGenerator are injected (design § Security controls).
    // Placed before the domain block, whose broader list still wins for domain files.
    files: ['apps/api/src/**/*.ts'],
    rules: {
      'no-restricted-properties': [
        'error',
        {
          object: 'Math',
          property: 'random',
          message: 'Inject the RandomSource port (node:crypto in main/).',
        },
      ],
    },
  },
  {
    // The site, the agent window and the design system render translated or passed-in strings only: a literal in JSX is a
    // missing i18n key (NFR-12, AWS-37, AGS-31; DSY-05 for the package, whose stories and tests may hold sample text).
    files: ['apps/web/src/**/*.tsx', 'apps/agent/src/**/*.tsx', 'packages/design-system/src/**/*.tsx'],
    ignores: ['packages/design-system/src/**/*.stories.tsx', 'packages/design-system/src/**/*.test.tsx'],
    plugins: { i18next },
    rules: { 'i18next/no-literal-string': ['error', { mode: 'jsx-only' }] },
  },
  {
    // Domain code is pure: no clocks, randomness or I/O — inject Clock / IdGenerator ports instead.
    files: ['apps/api/src/modules/*/domain/**/*.ts'],
    rules: {
      'no-restricted-globals': ['error', 'fetch', 'setTimeout', 'setInterval', 'process'],
      'no-restricted-properties': [
        'error',
        { object: 'Date', property: 'now', message: 'Inject the Clock port.' },
        { object: 'Math', property: 'random', message: 'Inject the IdGenerator / Random port.' },
      ],
    },
  },
  prettier,
);
