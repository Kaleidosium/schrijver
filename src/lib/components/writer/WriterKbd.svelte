<script lang="ts">
	import type { Snippet } from 'svelte';

	/**
	 * One key or chord, drawn as a keycap. Callers pass formatted text: a menu's or
	 * tooltip's shortcut, the Heading menu's Markdown hint, or one key of the guide.
	 */
	let { children }: { readonly children: Snippet } = $props();
</script>

<kbd
	translate="no"
	class="inline-flex min-w-6 items-center justify-center rounded-control border border-rule/80 bg-page px-1.5 py-0.5 font-mono text-step--1 font-medium text-muted shadow-resting"
>
	{@render children()}
</kbd>
