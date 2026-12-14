import adapter from '@sveltejs/adapter-node';
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';

/** @type {import('@sveltejs/kit').Config} */
const config = {
	preprocess: vitePreprocess(),
	kit: {
		// Cloud Run runs the Node server built by adapter-node (see Dockerfile)
		adapter: adapter({ out: 'build' })
	}
};

export default config;
