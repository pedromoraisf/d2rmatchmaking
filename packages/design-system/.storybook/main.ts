import type { StorybookConfig } from '@storybook/react-vite';

// Storybook is the design system's workbench and documentation (ADR 041, DSY-10, DSY-11). The static build is published
// with the site at /design-system/ (DSY-15), so asset URLs stay relative.
const config: StorybookConfig = {
  stories: ['../docs/**/*.mdx', '../src/**/*.stories.@(ts|tsx)'],
  addons: ['@storybook/addon-docs', '@storybook/addon-a11y', '@storybook/addon-vitest'],
  framework: '@storybook/react-vite',
  core: { disableTelemetry: true },
  typescript: { reactDocgen: false },
};

export default config;
