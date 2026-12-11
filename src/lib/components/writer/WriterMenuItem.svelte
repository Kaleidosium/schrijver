<script lang="ts">
	import { DropdownMenu } from 'bits-ui';
	import type { Snippet } from 'svelte';
	import { focusRing } from './writer-styles';

	type Shared = {
		readonly children: Snippet;
		readonly kbd?: string;
		/** Placement only (margin, flex, grid), never colour, type or state. */
		readonly class?: string;
	};
	type Plain = Shared &
		Omit<DropdownMenu.ItemProps, 'children' | 'child' | 'class'> & { readonly kind?: 'plain' };
	type Checkbox = Shared &
		Omit<DropdownMenu.CheckboxItemProps, 'children' | 'child' | 'class' | 'checked' | 'onCheckedChange'> & {
			readonly kind: 'checkbox';
			readonly checked: boolean;
			readonly onCheckedChange?: (checked: boolean) => void;
		};
	type Radio = Shared &
		Omit<DropdownMenu.RadioItemProps, 'children' | 'child' | 'class'> & { readonly kind: 'radio' };
	type Props = Plain | Checkbox | Radio;

	let { children, kbd, class: className, ...item }: Props = $props();

	// `group/item` lets a label that is quieter at rest (the Heading menu's Body text)
	// turn `ink` with the row when it is highlighted.
	const classes = $derived([
		'group/item flex min-h-8 cursor-pointer items-center gap-2 rounded-control px-2 py-1 select-none',
		'data-disabled:pointer-events-none data-disabled:opacity-40 data-highlighted:bg-wash data-highlighted:text-ink',
		focusRing,
		className
	]);
</script>

<!--
	The tick column: every row draws a 1rem slot, shown only when its menu holds a
	checkbox or radio row, so plain rows line up with ticked ones and File and Edit
	stay flush.
-->
{#snippet row(checked: boolean)}
	<span
		class="hidden w-4 shrink-0 text-center font-bold text-ink group-has-[[role=menuitemcheckbox],[role=menuitemradio]]/menu:block"
		aria-hidden="true">{checked ? '✓' : ''}</span
	>
	<span class="min-w-0 flex-1">{@render children()}</span>
	{#if kbd}
		<kbd class="ms-2 rounded-control border border-rule/80 bg-page px-1.5 py-0.5 font-mono text-[0.7rem] font-medium tracking-wide text-muted shadow-resting">{kbd}</kbd>
	{/if}
{/snippet}

{#if item.kind === 'checkbox'}
	{@const { kind: _, ...checkbox } = item}
	<DropdownMenu.CheckboxItem {...checkbox} class={classes}>
		{#snippet children({ checked })}
			{@render row(checked)}
		{/snippet}
	</DropdownMenu.CheckboxItem>
{:else if item.kind === 'radio'}
	{@const { kind: _, ...radio } = item}
	<DropdownMenu.RadioItem {...radio} class={classes}>
		{#snippet children({ checked })}
			{@render row(checked)}
		{/snippet}
	</DropdownMenu.RadioItem>
{:else}
	{@const { kind: _, ...plain } = item}
	<DropdownMenu.Item {...plain} class={classes}>
		{@render row(false)}
	</DropdownMenu.Item>
{/if}
