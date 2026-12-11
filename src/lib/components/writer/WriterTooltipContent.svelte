<script lang="ts">
	import { Tooltip } from 'bits-ui';
	import WriterKbd from './WriterKbd.svelte';
	import { raisedFloat } from './writer-styles';

	interface Props extends Omit<Tooltip.ContentProps, 'children' | 'child' | 'class'> {
		readonly label: string;
		readonly kbd?: string | undefined;
	}

	let { label, kbd, ...props }: Props = $props();

	const classes = [
		'z-50 flex items-center gap-2 px-2xs py-3xs font-sans text-step--1 text-ink select-none outline-none',
		raisedFloat
	];
</script>

<Tooltip.Content sideOffset={12} {...props} data-tooltip-content class={classes}>
	<span>{label}</span>
	{#if kbd}
		<WriterKbd>{kbd}</WriterKbd>
	{/if}
</Tooltip.Content>
