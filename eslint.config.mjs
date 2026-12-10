import js from '@eslint/js';
import ts from 'typescript-eslint';

export default [
  { ignores: ['.next/**', '.local/**', '.npm-cache/**', '.agent/**', '.agents/**', 'research/**', 'evidence/**', 'next-env.d.ts'] },
  js.configs.recommended,
  ...ts.configs.recommended,
];
