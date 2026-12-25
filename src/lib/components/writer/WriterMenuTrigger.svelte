<script lang="ts">
	import { ChevronDown, RotateCcw } from '@lucide/svelte';
	import type { Toolbar } from 'bits-ui';
	import type { Snippet } from 'svelte';
	import WriterButton from './WriterButton.svelte';
	import WriterIcon from './WriterIcon.svelte';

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
	destructive={failed}
>
	{@render children()}
	{#if failed}
		<WriterIcon icon={RotateCcw} kind="indicator" />
	{:else}
		<!-- The chevron turns when its menu is open. -->
		<span
			class="inline-flex shrink-0 group-data-[state=open]:rotate-180 motion-safe:transition-transform"
		>
			<WriterIcon icon={ChevronDown} kind="indicator" />
		</span>
	{/if}
</WriterButton>
