<script lang="ts">
	import { DropdownMenu } from 'bits-ui';

	/**
	 * The one separator style. `bar` divides groups in a bar, spaced by the strip's
	 * own gap, and keeps its 1px when the strip scrolls; `menu` divides rows in a
	 * menu. The rule above "Selection" in the statistics popover is a section
	 * border, not a separator.
	 */
	let { kind }: { readonly kind: 'menu' | 'bar' } = $props();
</script>

{#if kind === 'menu'}
	<DropdownMenu.Separator class="m-3xs h-px bg-rule" />
{:else}
	<span class="h-4 w-px shrink-0 bg-rule" aria-hidden="true"></span>
{/if}
