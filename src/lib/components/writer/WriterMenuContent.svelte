<script lang="ts">
	import { DropdownMenu, Popover } from 'bits-ui';
	import type { Snippet } from 'svelte';

	interface Props extends Omit<DropdownMenu.ContentProps, 'children' | 'child' | 'class'> {
		readonly children: Snippet;
		readonly compact?: boolean;
		readonly kind?: 'menu' | 'popover';
	}

	let { children, compact = false, kind = 'menu', ...props }: Props = $props();

	const classes = $derived([
		'z-50 max-w-[calc(100vw-1rem)] rounded-surface border border-rule bg-paper/98 font-sans text-[0.82rem] text-ink shadow-[0_8px_24px_rgba(0,0,0,0.06),0_2px_6px_rgba(0,0,0,0.03)] backdrop-blur-md outline-none',
		kind === 'popover' ? 'w-72 p-4' : compact ? 'min-w-48 px-1 py-1.5' : 'min-w-56 px-1 py-1.5'
	]);
</script>

{#if kind === 'popover'}
	<Popover.Content align="start" collisionPadding={8} sideOffset={12} {...props} class={classes}>
		{@render children()}
	</Popover.Content>
{:else}
	<DropdownMenu.Content align="start" collisionPadding={8} sideOffset={12} {...props} class={classes}>
		{@render children()}
	</DropdownMenu.Content>
{/if}
