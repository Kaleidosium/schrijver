<script lang="ts">
	import { DropdownMenu, Popover } from 'bits-ui';
	import type { Snippet } from 'svelte';
	import { raisedFloat } from './writer-styles';

	interface Props extends Omit<DropdownMenu.ContentProps, 'children' | 'child' | 'class'> {
		readonly children: Snippet;
		readonly compact?: boolean;
		readonly kind?: 'menu' | 'popover';
	}

	let { children, compact = false, kind = 'menu', ...props }: Props = $props();

	const classes = $derived([
		'group/menu z-50 max-w-[calc(100vw-1rem)] font-sans text-step-0 text-ink outline-none',
		raisedFloat,
		kind === 'popover' ? 'w-72 p-s' : compact ? 'min-w-48 p-3xs' : 'min-w-56 p-3xs'
	]);
</script>

{#if kind === 'popover'}
	<Popover.Content align="start" collisionPadding={8} sideOffset={12} {...props} class={classes}>
		{@render children()}
	</Popover.Content>
{:else}
	<DropdownMenu.Content
		align="start"
		collisionPadding={8}
		sideOffset={12}
		{...props}
		class={classes}
	>
		{@render children()}
	</DropdownMenu.Content>
{/if}
