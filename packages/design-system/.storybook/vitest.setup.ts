import * as a11yAddon from '@storybook/addon-a11y/preview';
import { setProjectAnnotations } from '@storybook/react-vite';
import * as preview from './preview.ts';

// The same preview as Storybook itself (tokens.css, one dark theme, a11y `test: 'error'`), so a story means the same
// thing in the workbench and in the test run.
setProjectAnnotations([a11yAddon, preview]);
