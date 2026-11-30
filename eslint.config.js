import globals from 'globals';
import pluginReact from 'eslint-plugin-react';
import pluginReactHooks from 'eslint-plugin-react-hooks';
import pluginPrettier from 'eslint-plugin-prettier';
import eslintConfigPrettier from 'eslint-config-prettier';
import tseslint from 'typescript-eslint';

export default [
	// TypeScript parser
	...tseslint.configs.recommended,

	// Files to lint
	{
		files: ['**/*.{js,jsx,ts,tsx}'],
		ignores: ['node_modules/**', 'dist/**', 'out/**'],
		languageOptions: {
			ecmaVersion: 2022,
			sourceType: 'module',
			globals: {
				...globals.browser,
				...globals.node,
				...globals.es2022,
			},
			parser: tseslint.parser,
		},
		settings: {
			react: {
				version: 'detect',
			},
		},
		plugins: {
			react: pluginReact,
			'react-hooks': pluginReactHooks,
			prettier: pluginPrettier,
		},
		rules: {
			...pluginReact.configs.recommended.rules,
			...pluginReactHooks.configs['recommended'].rules,
			...tseslint.configs.recommended.rules,
			...pluginPrettier.configs.recommended.rules,
			'prettier/prettier': 'error',

			// React rules
			'react/react-in-jsx-scope': 'off',
			'react/prop-types': 'off',

			// TypeScript rules
			'@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
			'@typescript-eslint/no-explicit-any': 'error',

			// General rules
			'no-unused-vars': 'off',
		},
	},

	// Prettier config
	eslintConfigPrettier,
];
