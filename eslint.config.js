import tseslint from 'typescript-eslint'

const allowed = ['!@orieljs/contracts', '!@orieljs/container', '!@orieljs/support', '!@orieljs/collections']

export default tseslint.config(
  // Kit templates and the extension's fixture app are application code with their own style; .e2e-work holds the apps
  // the matrix generates.
  { ignores: ['**/dist/**', '**/node_modules/**', '**/.turbo/**', 'src/Oriel/CreateApp/templates/**', 'src/Oriel/VSCode/test-integration/fixture-app/**', '.e2e-work/**', '.vercel-check/**', '.oriel-packs/**', 'e2e/test-results/**', 'e2e/playwright-report/**', 'tests/Obfuscate/fixtures/**', '.bench-work/**', 'bench/apps/**'] },
  ...tseslint.configs.recommended,
  {
    rules: {
      // A leading underscore is the standard way to mark a parameter as intentionally unused
      // (e.g. an interface stub implementation that doesn't need every argument yet).
      '@typescript-eslint/no-unused-vars': ['error', {
        args: 'after-used',
        argsIgnorePattern: '^_',
        varsIgnorePattern: '^_',
        caughtErrorsIgnorePattern: '^_',
      }],
    },
  },
  {
    // `declare namespace JSX { ... }` is the standard TypeScript shape for a custom JSX runtime's
    // element typings (jsxImportSource). Only the View package needs ambient namespace declarations.
    files: ['src/Oriel/View/**/*.{ts,tsx}'],
    rules: {
      '@typescript-eslint/no-namespace': ['error', { allowDeclarations: true }],
    },
  },
  {
    files: ['src/Oriel/**/*.{ts,tsx}'],
    ignores: ['src/Oriel/Foundation/**', 'src/Oriel/Framework/**', 'src/Oriel/Testing/**'],
    rules: {
      'no-restricted-imports': ['error', {
        patterns: [{ group: ['@orieljs/*', ...allowed], message: 'Components may only import contracts, container, support and collections (spec §3 rule 1).' }],
      }],
    },
  },
  {
    files: ['src/Oriel/Foundation/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': ['error', {
        patterns: [{ group: ['@orieljs/*', ...allowed, '!@orieljs/config', '!@orieljs/obfuscate'], message: 'Foundation may additionally import only @orieljs/config and @orieljs/obfuscate.' }],
      }],
    },
  },
  {
    files: ['src/Oriel/Testing/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': ['error', {
        patterns: [{ group: ['@orieljs/*', ...allowed, '!@orieljs/foundation', '!@orieljs/config', '!@orieljs/http'], message: 'Testing may additionally import only @orieljs/foundation, @orieljs/config and @orieljs/http.' }],
      }],
    },
  },
  {
    // Browser code: no server package and no Node API may reach the bundle.
    files: ['src/Oriel/InertiaClient/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': ['error', {
        patterns: [
          { group: ['@orieljs/*'], message: 'The Inertia client runs in the browser: it imports no @orieljs package.' },
          { group: ['node:*'], message: 'The Inertia client runs in the browser: no Node APIs.' },
        ],
      }],
    },
  },
  {
    // The Inertia adapters: browser code built on the Inertia client, never on a server package.
    files: ['src/Oriel/Inertia{React,Vue,Svelte,Solid,Angular}/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': ['error', {
        patterns: [
          { group: ['@orieljs/*', '!@orieljs/inertia-client'], message: 'An Inertia adapter imports only @orieljs/inertia-client from Oriel.' },
          { group: ['node:*'], message: 'An Inertia adapter runs in the browser: no Node APIs.' },
        ],
      }],
    },
  },
  {
    // The Live client runtime: browser code, morphdom only.
    files: ['src/Oriel/LiveClient/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': ['error', {
        patterns: [
          { group: ['@orieljs/*'], message: 'The Live client runs in the browser: it imports no @orieljs package.' },
          { group: ['node:*'], message: 'The Live client runs in the browser: no Node APIs.' },
        ],
      }],
    },
  },
  {
    // A Vite plugin: a dev tool that must not pull the server framework into the Vite process. Obfuscate, the class
    // renaming its builds do, is a leaf with no dependencies.
    files: ['src/Oriel/Vite/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': ['error', {
        patterns: [{ group: ['@orieljs/*', '!@orieljs/obfuscate'], message: 'The Vite plugin imports no @orieljs package but Obfuscate.' }],
      }],
    },
  },
  {
    files: ['src/Oriel/Contracts/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': ['error', { patterns: [{ group: ['@orieljs/*'], message: 'Contracts import nothing.' }] }],
    },
  },
  {
    files: ['src/Oriel/Collections/LazyCollection.ts'],
    rules: {
      '@typescript-eslint/no-this-alias': 'off',
    },
  },
)
