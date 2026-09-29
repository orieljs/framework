import tseslint from 'typescript-eslint'

const allowed = ['!@orieljs/contracts', '!@orieljs/container', '!@orieljs/support', '!@orieljs/collections']

export default tseslint.config(
  { ignores: ['**/dist/**', '**/node_modules/**', '**/.turbo/**'] },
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
        patterns: [{ group: ['@orieljs/*', ...allowed, '!@orieljs/config'], message: 'Foundation may additionally import only @orieljs/config.' }],
      }],
    },
  },
  {
    files: ['src/Oriel/Testing/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': ['error', {
        patterns: [{ group: ['@orieljs/*', ...allowed, '!@orieljs/foundation', '!@orieljs/config'], message: 'Testing may additionally import only @orieljs/foundation and @orieljs/config.' }],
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
