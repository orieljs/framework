import tseslint from 'typescript-eslint'

const allowed = ['!@orieljs/contracts', '!@orieljs/container', '!@orieljs/support', '!@orieljs/collections']

export default tseslint.config(
  { ignores: ['**/dist/**', '**/node_modules/**', '**/.turbo/**'] },
  ...tseslint.configs.recommended,
  {
    files: ['src/Oriel/**/*.ts'],
    ignores: ['src/Oriel/Foundation/**', 'src/Oriel/Framework/**'],
    rules: {
      'no-restricted-imports': ['error', {
        patterns: [{ group: ['@orieljs/*', ...allowed], message: 'Components may only import contracts, container, support and collections (spec §3 rule 1).' }],
      }],
    },
  },
  {
    files: ['src/Oriel/Foundation/**/*.ts'],
    rules: {
      'no-restricted-imports': ['error', {
        patterns: [{ group: ['@orieljs/*', ...allowed, '!@orieljs/config'], message: 'Foundation may additionally import only @orieljs/config.' }],
      }],
    },
  },
  {
    files: ['src/Oriel/Contracts/**/*.ts'],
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
