<script lang="ts">
	import type { LucideIcon } from '@lucide/svelte';

	/**
	 * One chrome icon, sized by its role in rem: `alone` in an icon-only control (1rem),
	 * `indicator` for the chevron and ↻ in its place (0.875rem), and `inline` before a
	 * label (0.75rem). The stroke is the root rule's `--stroke-icon`, drawn without
	 * scaling through `+layout.svelte`'s lucide props.
	 */
	let {
		icon: Icon,
		kind = 'alone'
	}: { readonly icon: LucideIcon; readonly kind?: 'alone' | 'indicator' | 'inline' } = $props();

	const sizes = {
		alone: 'size-icon',
		indicator: 'size-icon-indicator',
		inline: 'size-icon-inline'
	} as const;
</script>

<Icon class={[sizes[kind], 'shrink-0']} aria-hidden="true" />
