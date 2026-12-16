import js from '@eslint/js'
import reactHooks from 'eslint-plugin-react-hooks'
import tseslint from 'typescript-eslint'

export default tseslint.config(
  { ignores: ['out/', 'dist/', 'node_modules/', 'fixtures/'] },
  js.configs.recommended,
  {
    files: ['**/*.{ts,tsx}'],
    extends: [...tseslint.configs.recommended]
  },
  {
    files: ['src/renderer/**'],
    plugins: { 'react-hooks': reactHooks },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'warn'
    }
  },
  {
    files: ['src/engine/**'],
    rules: {
      '@typescript-eslint/no-restricted-imports': [
        'error',
        {
          paths: [
            { name: 'electron', message: 'Engine code must not import Electron, React or app layers.' },
            { name: 'react', message: 'Engine code must not import Electron, React or app layers.' },
            { name: 'react-dom', message: 'Engine code must not import Electron, React or app layers.' }
          ],
          patterns: [
            { group: ['react/*'], message: 'Engine code must not import Electron, React or app layers.' },
            {
              group: ['**/renderer/**', '**/main/**', '**/preload/**'],
              message: 'Engine code must not import Electron, React or app layers.'
            }
          ]
        }
      ]
    }
  },
  {
    files: ['src/renderer/**'],
    rules: {
      '@typescript-eslint/no-restricted-imports': [
        'error',
        {
          paths: ['electron', 'fs', 'child_process', 'path'].map((name) => ({
            name,
            message: 'Renderer may only use typed IPC; import engine types with `import type`.'
          })),
          patterns: [
            {
              group: ['node:*', '**/main/**', '**/preload/**'],
              message: 'Renderer may only use typed IPC; import engine types with `import type`.'
            },
            {
              group: ['**/engine/**'],
              allowTypeImports: true,
              message: 'Renderer may only use typed IPC; import engine types with `import type`.'
            }
          ]
        }
      ]
    }
  },
  {
    files: ['src/**'],
    rules: { 'no-console': 'error' }
  }
)
