<script lang="ts">
	import './layout.css';
	import { setLucideProps } from '@lucide/svelte';
	import favicon from '#lib/assets/favicon.svg';
	import type { LayoutProps } from './$types';

	const { children }: LayoutProps = $props();

	// Every icon's stroke is the root rule's --stroke-icon in CSS px, at any icon size.
	setLucideProps({ nonScalingStroke: true });
</script>

<svelte:head>
	<link rel="icon" href={favicon} />
</svelte:head>

{@render children()}
