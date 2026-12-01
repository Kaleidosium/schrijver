<script lang="ts">
	import { Tooltip } from 'bits-ui';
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
		<kbd class="rounded-control border border-rule/80 bg-page px-1.5 py-0.5 font-mono text-[0.7rem] font-medium tracking-wide text-muted shadow-resting">{kbd}</kbd>
	{/if}
</Tooltip.Content>
