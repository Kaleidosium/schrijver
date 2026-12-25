<script lang="ts">
	import { Toolbar } from 'bits-ui';
	import type { Snippet } from 'svelte';
	import { focusRing } from './writer-styles';

	interface Props extends Omit<Toolbar.ButtonProps, 'children' | 'child'> {
		readonly children: Snippet;
		readonly toolbar?: boolean;
		readonly variant?: 'quiet' | 'secondary' | 'primary';
		readonly size?: 'control' | 'compact' | 'icon' | 'action';
		readonly active?: boolean;
		readonly destructive?: boolean;
	}

	let {
		children,
		toolbar = false,
		variant = 'secondary',
		size = 'control',
		active = false,
		destructive = false,
		ref = $bindable(null),
		type = 'button',
		class: className,
		...props
	}: Props = $props();

	const sizes = {
		control:
			'h-(--size-control) min-h-(--size-control) gap-1.5 px-control-inline leading-none whitespace-nowrap',
		compact:
			'h-(--size-control) min-h-(--size-control) gap-1 px-1.5 leading-none whitespace-nowrap',
		icon: 'size-control min-h-(--size-control) leading-none whitespace-nowrap',
		action: 'min-h-8 max-w-full gap-1.5 px-3.5 py-1.5 text-center leading-tight'
	};
	// On is the solid chip from the on tokens. Its hover and open are explicit
	// data-[mode=on] rules, so no state depends on Tailwind's emit order.
	const quiet = [
		'border-transparent bg-transparent text-muted',
		'hover:bg-wash hover:text-ink data-[state=open]:bg-wash data-[state=open]:text-ink',
		'data-[mode=on]:border-(--color-on-border) data-[mode=on]:bg-(--color-on-fill) data-[mode=on]:text-(--color-on-text)',
		'data-[mode=on]:hover:bg-(--color-on-fill-washed) data-[mode=on]:hover:text-(--color-on-text)',
		'data-[mode=on]:data-[state=open]:bg-(--color-on-fill-washed) data-[mode=on]:data-[state=open]:text-(--color-on-text)'
	].join(' ');
	const classes = $derived([
		'group inline-flex shrink-0 cursor-pointer items-center justify-center rounded-control border font-sans text-step--1 font-medium transition-colors select-none disabled:pointer-events-none disabled:opacity-40',
		focusRing,
		sizes[size],
		variant === 'quiet' && quiet,
		variant === 'primary' &&
			(destructive
				? 'border-mark bg-mark text-paper hover:opacity-90'
				: 'border-accent bg-accent text-paper hover:border-accent-ink hover:bg-accent-ink'),
		variant === 'secondary' &&
			(destructive
				? 'border-rule bg-paper text-mark hover:border-mark/40 hover:bg-mark/5'
				: 'border-rule bg-paper text-muted hover:border-accent hover:text-ink'),
		className
	]);
</script>

{#if toolbar}
	<Toolbar.Button {...props} bind:ref {type} data-mode={active ? 'on' : 'off'} class={classes}>
		{@render children()}
	</Toolbar.Button>
{:else}
	<button {...props} bind:this={ref} {type} data-mode={active ? 'on' : 'off'} class={classes}>
		{@render children()}
	</button>
{/if}
