// The repository's shared rules (@d2rmm/config) plus the one the design system adds (DSY-05): components hold no
// user-facing string, so a literal in JSX is a missing prop. Stories and tests may hold sample text.
import i18next from 'eslint-plugin-i18next';
import base from '@d2rmm/config/eslint';

export default [
  { ignores: ['storybook-static/**'] },
  ...base,
  {
    files: ['src/**/*.tsx'],
    ignores: ['src/**/*.stories.tsx', 'src/**/*.test.tsx'],
    plugins: { i18next },
    rules: { 'i18next/no-literal-string': ['error', { mode: 'jsx-only' }] },
  },
];
