import eslint from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  eslint.configs.recommended,
  tseslint.configs.recommended,
  {
    ignores: ['dist', 'node_modules'],
  },
  {
    files: ['**/*.cjs'],
    languageOptions: {
      sourceType: 'commonjs',
      globals: {
        module: 'readonly',
        require: 'readonly',
        __dirname: 'readonly',
        __filename: 'readonly',
      },
    },
  },
  {
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'error',
        {
          argsIgnorePattern: '^_',
          varsIgnorePattern: '^_',
        },
      ],
      '@typescript-eslint/no-explicit-any': 'off',
      'no-useless-assignment': 'off',
      'no-control-regex': 'off',
      'no-constant-condition': 'off',
    },
  },
  {
    files: ['src/modules/**/*.ts'],
    rules: {
      'no-restricted-syntax': [
        'warn',
        {
          selector: 'ClassDeclaration[id.name=/(?:Manager|Helper|Utils)$/]',
          message:
            'Architecture Rule: Avoid vague "*Manager", "*Helper", or "*Utils" class names in src/modules/. Use cohesive domain nouns instead.',
        },
        {
          selector: 'ClassExpression[id.name=/(?:Manager|Helper|Utils)$/]',
          message:
            'Architecture Rule: Avoid vague "*Manager", "*Helper", or "*Utils" class names in src/modules/. Use cohesive domain nouns instead.',
        },
      ],
    },
  },
  {
    files: ['tests/**', '**/*.test.ts', '**/*.spec.ts'],
    rules: {
      '@typescript-eslint/no-unused-vars': 'off',
    },
  },
);
