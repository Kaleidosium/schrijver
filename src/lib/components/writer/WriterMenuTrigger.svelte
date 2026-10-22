<script lang="ts">
	import { ChevronDown, RotateCcw } from '@lucide/svelte';
	import type { Toolbar } from 'bits-ui';
	import type { Snippet } from 'svelte';
	import WriterButton from './WriterButton.svelte';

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
		...props
	}: Props = $props();
</script>

<WriterButton
	{...props}
	bind:ref
	{toolbar}
	variant={failed ? 'secondary' : 'quiet'}
	size={compact ? 'compact' : 'control'}
	active={active && !failed}
	activeAppearance="underline"
	destructive={failed}
>
	{@render children()}
	{#if failed}
		<RotateCcw size={14} class="shrink-0" aria-hidden="true" />
	{:else}
		<ChevronDown size={14} class="shrink-0 opacity-70 transition-transform duration-150 group-data-[state=open]:rotate-180" aria-hidden="true" />
	{/if}
</WriterButton>
