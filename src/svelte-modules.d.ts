// For `vp check`, which can't read components yet. Svelte ships this declaration, but svelte-check
// removes it from node_modules under TypeScript 7. `tsconfig.svelte.json` excludes this file.
declare module '*.svelte' {
	import type { Component } from 'svelte';
	const component: Component;
	export default component;
}
