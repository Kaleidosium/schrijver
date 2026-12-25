<script lang="ts">
	import type { Snippet } from 'svelte';

	/**
	 * The one section-label style: the rail headings, the guide's group labels and
	 * "Selection". It has no margin of its own.
	 */
	let {
		as = 'div',
		children,
		class: className
	}: {
		readonly as?: 'h2' | 'h3' | 'div';
		readonly children: Snippet;
		/** Placement only (margin, flex), never colour, type or state. */
		readonly class?: string;
	} = $props();
</script>

<svelte:element
	this={as}
	class={['text-step--1 font-bold tracking-wider text-muted uppercase', className]}
>
	{@render children()}
</svelte:element>
