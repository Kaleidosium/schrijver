<script lang="ts">
	import { ChevronDown, RotateCcw } from '@lucide/svelte';
	import { Toolbar } from 'bits-ui';
	import type { Snippet } from 'svelte';

	interface Props extends Omit<Toolbar.ButtonProps, 'children' | 'child' | 'class'> {
		readonly children: Snippet;
		readonly toolbar?: boolean;
		readonly compact?: boolean;
		readonly active?: boolean;
		readonly failed?: boolean;
	}

	let {
		children,
		toolbar = true,
		compact = false,
		active = false,
		failed = false,
		ref = $bindable(null),
		type = 'button',
		...props
	}: Props = $props();

	const classes = $derived([
		'group flex h-7 min-h-7 shrink-0 cursor-pointer items-center rounded border font-sans text-[0.78rem] font-medium leading-none whitespace-nowrap transition-colors select-none focus-visible:outline-2 focus-visible:outline-offset-1 disabled:pointer-events-none disabled:opacity-40',
		compact ? 'gap-1 px-1.5' : 'gap-1.5 px-2',
		failed
			? 'border-rule bg-paper text-mark hover:border-mark/40 hover:bg-mark/5 focus-visible:outline-mark'
			: 'border-transparent bg-transparent text-muted hover:border-rule hover:bg-paper hover:text-accent-ink focus-visible:border-rule focus-visible:bg-paper focus-visible:text-accent-ink focus-visible:outline-accent data-[state=open]:border-rule data-[state=open]:bg-paper data-[state=open]:text-accent-ink data-[mode=on]:text-accent-ink data-[mode=on]:underline data-[mode=on]:decoration-1 data-[mode=on]:underline-offset-4'
	]);
</script>

{#snippet content()}
	{@render children()}
	{#if failed}
		<RotateCcw size={14} class="shrink-0" aria-hidden="true" />
	{:else}
		<ChevronDown size={14} class="shrink-0 opacity-70 transition-transform duration-150 group-data-[state=open]:rotate-180" aria-hidden="true" />
	{/if}
{/snippet}

{#if toolbar}
	<Toolbar.Button {...props} bind:ref {type} data-mode={active ? 'on' : 'off'} class={classes}>
		{@render content()}
	</Toolbar.Button>
{:else}
	<button {...props} bind:this={ref} {type} data-mode={active ? 'on' : 'off'} class={classes}>
		{@render content()}
	</button>
{/if}
