import type { Linter } from 'eslint';
import type ts from 'typescript';
// The application compiler remains authoritative. This parser is pinned and isolated.
import tseslint from 'typescript-eslint';

export const rules: Linter.RulesRecord = {
  '@typescript-eslint/no-explicit-any': 'error',
  '@typescript-eslint/no-unsafe-assignment': 'error',
  '@typescript-eslint/no-unsafe-return': 'error',
  '@typescript-eslint/no-unsafe-argument': 'error',
  '@typescript-eslint/no-unsafe-member-access': 'error',
  '@typescript-eslint/no-unsafe-call': 'error',
  '@typescript-eslint/no-unsafe-type-assertion': 'error',
  '@typescript-eslint/no-non-null-assertion': 'error',
  '@typescript-eslint/ban-ts-comment': ['error', {
    'ts-expect-error': 'allow-with-description', 'ts-ignore': true,
    'ts-nocheck': true, minimumDescriptionLength: 10,
  }],
};

export function policy(root: string, parserOptions: { programs: ts.Program[] }): Linter.Config {
  return {
    files: ['**/*.{ts,tsx,mts,cts}'],
    linterOptions: { noInlineConfig: true, reportUnusedDisableDirectives: 'error' },
    languageOptions: {
      parser: tseslint.parser,
      parserOptions: { tsconfigRootDir: root, ...parserOptions },
    },
    plugins: { '@typescript-eslint': tseslint.plugin },
    rules,
  };
}
