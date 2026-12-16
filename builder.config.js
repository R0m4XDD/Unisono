module.exports = {
	appDirectory: '.',
	craBuildDirectory: './out',
	directories: {
		output: 'dist',
	},
	files: [
		'main/**/*',
		'preload/**/*',
		'renderer/**/*',
		'out/**/*',
		'package.json',
	],
	extraMetadata: {
		dependencies: ['better-sqlite3'],
	},
};