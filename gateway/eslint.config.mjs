import js from '@eslint/js';
import stylistic from '@stylistic/eslint-plugin';
import { defineConfig, globalIgnores } from 'eslint/config';
import tseslint from 'typescript-eslint';

export default defineConfig(
  globalIgnores([ 'dist' ]),
  {
    'files': [ '**/*.ts' ],
    'extends': [ js.configs.recommended, tseslint.configs.recommended ],
    'plugins': { '@stylistic': stylistic },
    'rules': {
      '@typescript-eslint/array-type': [ 'error', { 'default': 'array-simple' } ],
      'brace-style': [ 'error', '1tbs', { 'allowSingleLine': true } ],
      '@stylistic/comma-spacing': 'error',
      '@typescript-eslint/consistent-type-assertions': [ 'error', { 'assertionStyle': 'as', 'objectLiteralTypeAssertions': 'allow' } ],
      '@typescript-eslint/explicit-function-return-type': 'off',
      'indent': [ 'error', 2 ],
      '@stylistic/member-delimiter-style': [ 'error', {
        'multiline': {
          'delimiter': 'semi',
          'requireLast': true
        },
        'singleline': {
          'delimiter': 'semi',
          'requireLast': false
        }
      } ],
      '@typescript-eslint/naming-convention': [ 'error',
        {
          'selector': 'variableLike',
          'format': [ 'camelCase', 'UPPER_CASE' ],
          'filter': {
            'match': false,
            'regex': '^(_id|_rev|_attachments)$'
          }
        },
        {
          'selector': 'variable',
          'modifiers': [ 'exported' ],
          'format': [ 'PascalCase', 'camelCase', 'UPPER_CASE' ]
        },
        {
          'selector': 'typeLike',
          'format': [ 'PascalCase' ]
        },
        {
          'selector': 'enumMember',
          'format': [ 'UPPER_CASE' ]
        },
        {
          'selector': 'property',
          'modifiers': [ 'static' ],
          'format': [ 'camelCase', 'UPPER_CASE' ]
        },
        {
          'selector': 'property',
          'modifiers': [ 'private' ],
          'format': [ 'camelCase', 'snake_case' ]
        },
        {
          'selector': 'method',
          'modifiers': [ 'private' ],
          'format': [ 'camelCase' ]
        },
        {
          'selector': 'interface',
          'format': [ 'PascalCase' ]
        },
        {
          'selector': 'class',
          'format': [ 'PascalCase' ]
        }
      ],
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/no-inferrable-types': [ 'error', { 'ignoreParameters': true } ],
      '@typescript-eslint/no-non-null-assertion': 'error',
      '@typescript-eslint/no-shadow': 'error',
      '@typescript-eslint/no-unused-expressions': 'error',
      '@typescript-eslint/no-use-before-define': 'error',
      '@stylistic/quotes': [ 'error', 'single' ],
      '@stylistic/semi': [ 'error', 'always' ],
      '@typescript-eslint/triple-slash-reference': 'error',
      '@stylistic/type-annotation-spacing': 'error',
      'array-bracket-spacing': [ 'error', 'always' ],
      'arrow-body-style': 'error',
      'arrow-parens': [ 'error', 'always' ],
      'camelcase': 'off',
      'comma-dangle': 'off',
      'complexity': 'off',
      'constructor-super': 'error',
      'dot-notation': 'error',
      'eol-last': 'error',
      'eqeqeq': [ 'error', 'allow-null' ],
      'guard-for-in': 'error',
      'id-denylist': [ 'error', 'any', 'number', 'string', 'boolean', 'undefined' ],
      'id-match': 'error',
      'keyword-spacing': [ 'error', { 'before': true, 'after': true } ],
      'max-len': [ 'error', { 'code': 140 } ],
      'new-parens': 'error',
      'no-array-constructor': 'error',
      'no-bitwise': 'error',
      'no-caller': 'error',
      'no-cond-assign': 'error',
      'no-console': [ 'error', { 'allow': [ 'debug', 'info', 'time', 'timeEnd', 'trace' ] } ],
      'no-debugger': 'error',
      'no-empty': 'off',
      'no-empty-function': 'error',
      'no-eval': 'error',
      'no-extra-semi': 'off',
      'no-fallthrough': 'error',
      'no-invalid-this': 'error',
      'no-irregular-whitespace': 'error',
      'no-magic-numbers': 'off',
      'no-misleading-character-class': 'error',
      'no-multi-spaces': 'error',
      'no-multi-str': 'error',
      'no-new-wrappers': 'error',
      'no-redeclare': 'error',
      'no-sequences': 'error',
      'no-shadow-restricted-names': 'error',
      'no-sparse-arrays': 'error',
      'no-template-curly-in-string': 'error',
      'no-throw-literal': 'error',
      'no-trailing-spaces': 'error',
      'no-undef-init': 'error',
      'no-underscore-dangle': 'off',
      'no-unsafe-finally': 'error',
      'no-unused-labels': 'error',
      'no-var': 'error',
      'object-curly-spacing': [ 'error', 'always' ],
      'object-shorthand': 'error',
      'prefer-arrow-callback': 'error',
      'prefer-const': 'error',
      'prefer-rest-params': 'error',
      'prefer-spread': 'error',
      'prefer-template': 'error',
      'quote-props': 'error',
      'radix': 'error',
      'space-before-function-paren': 'off',
      'spaced-comment': 'error',
      'use-isnan': 'error',
      'valid-typeof': 'error'
    }
  }
);
