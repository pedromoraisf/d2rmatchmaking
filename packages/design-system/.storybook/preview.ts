import type { Preview } from '@storybook/react-vite';
import { themes } from 'storybook/theming';
import '../tokens.css';
import './preview.css';

// One dark theme (ADR 041): the canvas takes the page surface from the tokens, never a second theme.
const preview: Preview = {
  parameters: {
    layout: 'centered',
    backgrounds: { disable: true },
    controls: { expanded: true },
    docs: { theme: themes.dark },
    // Every story is checked by axe; a violation fails the story test run (DSY-12).
    a11y: { test: 'error' },
    options: {
      storySort: { order: ['Foundations', 'Components', 'Shell'] },
    },
  },
};

export default preview;
