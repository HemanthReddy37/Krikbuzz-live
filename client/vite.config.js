export default { esbuild: { jsx: 'automatic' }, server: { proxy: { '/api': 'http://localhost:3000', '/ws': { target: 'ws://localhost:3000', ws: true } } } };
