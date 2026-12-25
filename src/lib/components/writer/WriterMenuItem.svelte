<script lang="ts">
	import { DropdownMenu } from 'bits-ui';
	import type { Snippet } from 'svelte';
	import WriterKbd from './WriterKbd.svelte';
	import { focusRing } from './writer-styles';

	interface Shared {
		readonly children: Snippet;
		readonly kbd?: string;
		/** Placement only (margin, flex, grid), never colour, type or state. */
		readonly class?: string;
	}
	type Plain = Shared &
		Omit<DropdownMenu.ItemProps, 'children' | 'child' | 'class'> & { readonly kind?: 'plain' };
	type Checkbox = Shared &
		Omit<
			DropdownMenu.CheckboxItemProps,
			'children' | 'child' | 'class' | 'checked' | 'onCheckedChange'
		> & {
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
		aria-hidden="true"
	>
		{checked ? '✓' : ''}
	</span>
	<!-- The label keeps 16px clear of the shortcut: the row's gap plus its own end margin. -->
	<span class={['min-w-0 flex-1', kbd && 'me-2']}>{@render children()}</span>
	{#if kbd}
		<WriterKbd>{kbd}</WriterKbd>
	{/if}
{/snippet}

{#if item.kind === 'checkbox'}
	{const { kind: _, ...checkbox } = $derived(item)}
	<DropdownMenu.CheckboxItem {...checkbox} class={classes}>
		{#snippet children({ checked })}
			{@render row(checked)}
		{/snippet}
	</DropdownMenu.CheckboxItem>
{:else if item.kind === 'radio'}
	{const { kind: _, ...radio } = $derived(item)}
	<DropdownMenu.RadioItem {...radio} class={classes}>
		{#snippet children({ checked })}
			{@render row(checked)}
		{/snippet}
	</DropdownMenu.RadioItem>
{:else}
	{const { kind: _, ...plain } = $derived(item)}
	<DropdownMenu.Item {...plain} class={classes}>
		{@render row(false)}
	</DropdownMenu.Item>
{/if}
