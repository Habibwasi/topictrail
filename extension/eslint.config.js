import js from '@eslint/js';
import globals from 'globals';
import reactHooks from 'eslint-plugin-react-hooks';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['.output', '.wxt'] },
  {
    files: ['**/*.{ts,tsx}'],
    extends: [js.configs.recommended, tseslint.configs.recommended, reactHooks.configs.flat.recommended],
    languageOptions: { globals: globals.browser },
  },
  {
    // R-24: lib/ is plain TypeScript so the capture script and SyncClient can reuse it.
    files: ['lib/**/*.ts'],
    rules: {
      'no-restricted-imports': ['error', { patterns: ['react', 'react-dom', 'react/*', 'react-dom/*'] }],
    },
  },
  {
    // BAC-8 R-18: the YouTube content script stores nothing, so its code may not pull in
    // storage or consent modules (writes go through the background).
    files: [
      'entrypoints/youtube.content.ts',
      'entrypoints/article.content.ts',
      'lib/contentCaptureScript.ts',
      'lib/articleCapture.ts',
      'lib/engagement.ts',
      'lib/urlRules.ts',
      'lib/youtube/page.ts',
      'lib/webpage/page.ts',
      'lib/webpage/engagementProbe.ts',
      'lib/webpage/browserAdapter.ts',
    ],
    ignores: ['**/*.test.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            'react',
            'react-dom',
            'react/*',
            'react-dom/*',
            '**/extensionStorage',
            '**/consentManager',
            '**/captureRules',
            '**/syncClient',
            '**/auth',
            'wxt/utils/storage',
            'firebase/*',
          ],
        },
      ],
    },
  },
);
