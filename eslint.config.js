import firebaseRulesPlugin from '@firebase/eslint-plugin-security-rules';
import reactHooks from 'eslint-plugin-react-hooks';
import esbuild from 'esbuild';
import * as espree from 'espree';

const tsxEspreeParser = {
  parseForESLint(code, options) {
    const transformed = esbuild.transformSync(code, {
      loader: 'tsx',
      jsx: 'preserve',
      format: 'esm',
      target: 'esnext',
    });
    const stripped = esbuild.transformSync(transformed.code, {
      loader: 'jsx',
      jsx: 'transform',
      format: 'esm',
      target: 'esnext',
    });
    const ast = espree.parse(stripped.code, {
      ecmaVersion: 'latest',
      sourceType: 'module',
      loc: true,
      range: true,
      tokens: true,
      comment: true,
    });
    return { ast, scopeManager: null, visitorKeys: null };
  },
};

export default [
  {
    ignores: ['dist/**/*', 'node_modules/**/*', 'android/**/*'],
  },
  firebaseRulesPlugin.configs['flat/recommended'],
  {
    files: ['src/**/*.{ts,tsx}'],
    languageOptions: {
      parser: tsxEspreeParser,
      parserOptions: {
        ecmaVersion: 'latest',
        sourceType: 'module',
      },
    },
    plugins: {
      'react-hooks': reactHooks,
    },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'warn',
    },
  },
];
