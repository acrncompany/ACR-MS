// @ts-check
const eslint = require('@eslint/js');
const { defineConfig } = require('eslint/config');
const tseslint = require('typescript-eslint');
const angular = require('angular-eslint');

module.exports = defineConfig([
  {
    files: ['**/*.ts'],
    extends: [
      eslint.configs.recommended,
      tseslint.configs.recommended,
      tseslint.configs.stylistic,
      angular.configs.tsRecommended,
    ],
    processor: angular.processInlineTemplates,
    rules: {
      '@angular-eslint/directive-selector': [
        'error',
        {
          type: 'attribute',
          prefix: 'app',
          style: 'camelCase',
        },
      ],
      '@angular-eslint/component-selector': [
        'error',
        {
          type: 'element',
          prefix: 'app',
          style: 'kebab-case',
        },
      ],
    },
  },
  {
    files: ['**/*.html'],
    extends: [angular.configs.templateRecommended, angular.configs.templateAccessibility],
    rules: {},
  },
  {
    // App boundary: the tenant app never imports the platform app.
    files: ['src/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['**/platform/src/**'],
              message: 'The tenant app must not import the platform app.',
            },
          ],
        },
      ],
    },
  },
  {
    // App boundary: the platform app uses ONLY the shared UI (src/app/shared) and the shared core
    // pieces (config, http, theme, dialog chrome) of src/app; never tenant features, tenant
    // auth/session or the tenant layout.
    files: ['platform/src/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: [
                '**/src/app/features/**',
                '**/src/app/core/auth/**',
                '**/src/app/core/layout/*',
                '!**/src/app/core/layout/dialog-chrome',
              ],
              message:
                'The platform app may import only src/app/shared and src/app/core/{config,http,theme} (and the dialog chrome).',
            },
          ],
        },
      ],
    },
  },
]);
