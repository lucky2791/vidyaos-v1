// Catches mistakes, not style. "any" is allowed for database rows until they have types.
import js from '@eslint/js';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['dist/**', 'node_modules/**'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: { globals: globals.node },
    rules: {
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_', ignoreRestSiblings: true }],
      'no-constant-condition': ['error', { checkLoops: false }],
    },
  },
  {
    // Application queries go through Drizzle (core/orm.ts), not tx`...`.
    files: ['src/modules/**/*.ts', 'src/jobs/**/*.ts'],
    rules: {
      'no-restricted-syntax': ['error', {
        selector: "TaggedTemplateExpression[tag.name='tx']",
        message: 'Write queries with orm(tx), or report(tx, sql`...`) for a complex report.',
      }],
    },
  },
);
