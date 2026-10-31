import { defineConfig } from 'wxt';

// See https://wxt.dev/api/reference/wxt/interfaces/inlineconfig.html
export default defineConfig({
  modules: ['@wxt-dev/module-react'],
  manifest: {
    name: 'TopicTrail',
    description: 'Captures the videos and pages you engaged with, grouped by topic.',
    // R-21: storage only. No host permissions, content scripts or tabs.
    permissions: ['storage'],
  },
});
