import { defineConfig, globalIgnores } from "eslint/config";
import typescriptEslint from "@typescript-eslint/eslint-plugin";
import angularEslint from "@angular-eslint/eslint-plugin";
import stylistic from "@stylistic/eslint-plugin";
import _import from "eslint-plugin-import";
import jsdoc from "eslint-plugin-jsdoc";
import preferArrow from "eslint-plugin-prefer-arrow";
import { fixupPluginRules } from "@eslint/compat";
import path from "node:path";
import { fileURLToPath } from "node:url";
import js from "@eslint/js";
import { FlatCompat } from "@eslint/eslintrc";
import angularTemplate from "@html-eslint/eslint-plugin-angular-template";
import templateParser from "@angular-eslint/template-parser";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const compat = new FlatCompat({
    baseDirectory: __dirname,
    recommendedConfig: js.configs.recommended,
    allConfig: js.configs.all
});

const rxjsPath = {
    name: "rxjs/Rx",
    message: "Please import directly from 'rxjs' instead",
};

const markdownPaths = ["markdown-it", "markdown-it-emoji"].map(name => ({
    name,
    message: "Render through MarkdownRenderService, which sanitizes the generated HTML",
}));

const reachesIntoShared = "^\\.{1,2}/(?:.*/)?shared/";
const rootIntoBucket = "^\\./[^/]+/";
const bucketPastItself = "^\\.\\./(?!\\.\\./)";
const nestedPastBucket = "^\\.\\./\\.\\./(?!\\.\\./)";

const restrictedImports = (bucketRegex, paths = [rxjsPath, ...markdownPaths]) => ["error", {
    paths,
    patterns: [reachesIntoShared, bucketRegex].filter(Boolean).map(regex => ({
        regex,
        message: "Import shared files through @shared/*; only files in the same bucket stay relative",
    })),
}];

export default defineConfig([globalIgnores(["projects/**/*", "gateway/**/*"]), {
    files: ["**/*.ts"],
    extends: compat.extends("plugin:@angular-eslint/template/process-inline-templates"),

    plugins: {
        "@typescript-eslint": typescriptEslint,
        "@angular-eslint": angularEslint,
        "@stylistic": stylistic,
        import: fixupPluginRules(_import),
        jsdoc,
        "prefer-arrow": preferArrow,
    },

    languageOptions: {
        ecmaVersion: 2020,
        sourceType: "module",

        parserOptions: {
            project: ["tsconfig.json"],
            createDefaultProgram: true,
        },
    },

    rules: {
        "@angular-eslint/component-selector": ["error", {
            type: "element",
            prefix: "planet",
            style: "kebab-case",
        }],

        "@angular-eslint/directive-selector": ["error", {
            type: "attribute",
            prefix: "planet",
            style: "camelCase",
        }],

        "@typescript-eslint/consistent-type-definitions": "error",
        "@typescript-eslint/dot-notation": "off",

        "@typescript-eslint/explicit-member-accessibility": ["off", {
            accessibility: "explicit",
        }],

        "@typescript-eslint/no-use-before-define": "error",
        "brace-style": ["error", "1tbs"],

        indent: ["error", 2, {
            SwitchCase: 1,
            flatTernaryExpressions: true,
        }],

        "id-blacklist": "error",
        "@typescript-eslint/interface-name-prefix": "off",
        "sort-keys": "off",
        "@angular-eslint/component-class-suffix": "error",
        "@angular-eslint/contextual-lifecycle": "error",
        "@angular-eslint/directive-class-suffix": "error",
        "@angular-eslint/no-conflicting-lifecycle": "error",
        "@angular-eslint/no-input-rename": "error",
        "@angular-eslint/no-inputs-metadata-property": "error",
        "@angular-eslint/no-output-native": "error",
        "@angular-eslint/no-output-on-prefix": "error",
        "@angular-eslint/no-output-rename": "error",
        "@angular-eslint/no-outputs-metadata-property": "error",
        "@angular-eslint/use-lifecycle-interface": "error",
        "@angular-eslint/use-pipe-transform-interface": "error",
        "@stylistic/member-delimiter-style": [
          "error",
          {
            "multiline": {
              "delimiter": "semi",
              "requireLast": true
            },
            "singleline": {
              "delimiter": "comma",
              "requireLast": false
            }
          }
        ],
        "@typescript-eslint/adjacent-overload-signatures": "error",
        "@typescript-eslint/array-type": "off",
        "@typescript-eslint/consistent-type-assertions": "error",
        "@typescript-eslint/member-ordering": [
          "error",
          { "classes": [ "field", "constructor", "method"] }
        ],
        "@typescript-eslint/naming-convention": [
          "error",
          {
            "selector": "import",
            "format": ["camelCase", "PascalCase"]
          },

          {
            "selector": "variable",
            "format": ["camelCase", "UPPER_CASE"],
            "leadingUnderscore": "allowSingleOrDouble",
            "trailingUnderscore": "allowSingleOrDouble",
            "filter": {
              "regex": "(derived_key|password_scheme|Chart)",
              "match": false
            }
          },

          {
            "selector": "typeLike",
            "format": ["PascalCase"]
          },

          {
            "selector": "classMethod",
            "format": ["PascalCase", "camelCase"]
          },

        ],
        "@typescript-eslint/no-empty-function": "off",
        "@typescript-eslint/no-empty-interface": "error",
        "@typescript-eslint/no-explicit-any": "off",

        "@typescript-eslint/no-inferrable-types": ["error", {
            ignoreParameters: true,
        }],

        "@typescript-eslint/no-misused-new": "error",
        "@typescript-eslint/no-namespace": "error",
        "@typescript-eslint/no-non-null-assertion": "error",
        "@typescript-eslint/no-parameter-properties": "off",

        "@typescript-eslint/no-restricted-types": ["error", {
            types: {
                Object: {
                    message: "Avoid using the `Object` type. Did you mean `object`?",
                },

                Function: {
                    message: "Avoid using the `Function` type. Prefer a specific function type, like `() => void`.",
                },

                Boolean: {
                    message: "Avoid using the `Boolean` type. Did you mean `boolean`?",
                },

                Number: {
                    message: "Avoid using the `Number` type. Did you mean `number`?",
                },

                String: {
                    message: "Avoid using the `String` type. Did you mean `string`?",
                },

                Symbol: {
                    message: "Avoid using the `Symbol` type. Did you mean `symbol`?",
                },
            },
        }],

        "@typescript-eslint/no-unused-expressions": "error",
        "@typescript-eslint/no-var-requires": "off",
        "@typescript-eslint/prefer-for-of": "error",
        "@typescript-eslint/prefer-function-type": "error",
        "@typescript-eslint/prefer-namespace-keyword": "error",

        "@typescript-eslint/triple-slash-reference": ["error", {
            path: "always",
            types: "prefer-import",
            lib: "always",
        }],

        "@typescript-eslint/unified-signatures": "error",
        "one-var": ["error", "never"],
        complexity: "off",
        "constructor-super": "error",
        "eqeqeq": ["error", "smart"],
        "guard-for-in": "error",
        "id-match": "error",
        "import/no-deprecated": "warn",
        "jsdoc/no-types": "error",
        "max-classes-per-file": "off",
        "no-bitwise": "error",
        "no-caller": "error",
        "no-cond-assign": "error",

        "no-console": ["error", {
            allow: [
                "log",
                "warn",
                "dir",
                "timeLog",
                "assert",
                "clear",
                "count",
                "countReset",
                "group",
                "groupEnd",
                "table",
                "dirxml",
                "error",
                "groupCollapsed",
                "Console",
                "profile",
                "profileEnd",
                "timeStamp",
                "context",
            ],
        }],

        "no-debugger": "error",
        "no-empty": "off",
        "no-eval": "error",
        "no-fallthrough": "error",
        "no-invalid-this": "off",
        "no-new-wrappers": "error",

        "no-restricted-imports": restrictedImports(),

        "@typescript-eslint/no-shadow": ["error", {
            hoist: "all",
        }],

        "no-throw-literal": "error",
        "no-undef-init": "error",
        "no-underscore-dangle": [
          "error",
          {
            "allow": [
              "_attachments",
              "_filter",
              "_id",
              "_placeholder",
              "_required",
              "_rev",
              "_tableState",
              "_textValue",
              "_value",
              "_deleted",
              "_replication_state",
              "_changeDetectorRef",
              "__karma__"
            ]
          }
        ],
        "no-unsafe-finally": "error",
        "no-unused-labels": "error",
        radix: "error",
        "use-isnan": "error",
        "valid-typeof": "off",
        "arrow-body-style": "error",
        "arrow-parens": "off",
        "comma-dangle": "off",
        curly: "error",
        "eol-last": "error",
        "jsdoc/check-alignment": "error",

        "max-len": ["error", {
            code: 140,
        }],

        "new-parens": "error",
        "no-multiple-empty-lines": "off",
        "no-trailing-spaces": "error",
        "quote-props": ["error", "as-needed"],
        "space-before-function-paren": [
          "error",
          {
            "anonymous": "never",
            "asyncArrow": "always",
            "named": "never"
          }
        ],
        "no-var": "error",
        "object-shorthand": ["error", "always"],
        quotes: "off",

        "@stylistic/quotes": ["error", "single", {
            allowTemplateLiterals: "never",
        }],

        "@stylistic/semi": ["error", "always"],
        "@stylistic/type-annotation-spacing": "error",
        "prefer-arrow/prefer-arrow-functions": "error",
        "prefer-const": "error",
    },
}, {
    files: ["e2e/**/*.ts"],
    languageOptions: {
        parserOptions: {
            project: ["e2e/tsconfig.json"],
        },
    },
}, {
    files: ["src/app/shared/*.ts"],
    rules: {
        "no-restricted-imports": restrictedImports(rootIntoBucket),
    },
}, {
    files: ["src/app/shared/*/*.ts"],
    rules: {
        "no-restricted-imports": restrictedImports(bucketPastItself),
    },
}, {
    files: ["src/app/shared/*/*/*.ts"],
    rules: {
        "no-restricted-imports": restrictedImports(nestedPastBucket),
    },
}, {
    files: ["src/app/shared/markdown/markdown-render.service.ts"],
    rules: {
        "no-restricted-imports": restrictedImports(bucketPastItself, [rxjsPath]),
    },
}, {
    files: ["**/*.html"],
    extends: compat.extends("plugin:@angular-eslint/template/recommended"),
    plugins: {
      "@html-eslint/angular-template": angularTemplate,
    },
    languageOptions: {
      parser: templateParser,
    },
    rules: {
      ...angularTemplate.configs.recommended.rules,
      "@html-eslint/angular-template/id-naming-convention": ["error", "kebab-case"],
      "@html-eslint/angular-template/no-ineffective-attrs": "warn",
      "@html-eslint/angular-template/no-invalid-attr-value": "warn"
    }
}]);
