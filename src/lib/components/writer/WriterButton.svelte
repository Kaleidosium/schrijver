<script lang="ts">
	import { Toolbar } from 'bits-ui';
	import type { Snippet } from 'svelte';

	interface Props extends Omit<Toolbar.ButtonProps, 'children' | 'child'> {
		readonly children: Snippet;
		readonly toolbar?: boolean;
		readonly variant?: 'quiet' | 'secondary' | 'primary';
		readonly size?: 'control' | 'compact' | 'icon' | 'action';
		readonly active?: boolean;
		readonly activeAppearance?: 'background' | 'underline';
		readonly destructive?: boolean;
	}

	let {
		children,
		toolbar = false,
		variant = 'secondary',
		size = 'control',
		active = false,
		activeAppearance = 'background',
		destructive = false,
		ref = $bindable(null),
		type = 'button',
		class: className,
		...props
	}: Props = $props();

	const sizes = {
		control: 'h-(--size-control) min-h-(--size-control) gap-1.5 px-2',
		compact: 'h-(--size-control) min-h-(--size-control) gap-1 px-1.5',
		icon: 'size-control min-h-(--size-control)',
		action: 'min-h-8 gap-1.5 px-3.5 py-1.5'
	};
	const classes = $derived([
		'group inline-flex shrink-0 cursor-pointer items-center justify-center rounded-control border font-sans text-[0.78rem] font-medium leading-none whitespace-nowrap transition-colors select-none focus-visible:outline-2 focus-visible:outline-offset-1 disabled:pointer-events-none disabled:opacity-40',
		sizes[size],
		variant === 'quiet' && 'border-transparent bg-transparent text-muted hover:border-rule hover:bg-paper hover:text-accent-ink focus-visible:border-rule focus-visible:bg-paper focus-visible:text-accent-ink focus-visible:outline-accent data-[state=open]:border-rule data-[state=open]:bg-paper data-[state=open]:text-accent-ink data-[mode=on]:text-accent-ink',
		variant === 'quiet' && (activeAppearance === 'underline'
			? 'data-[mode=on]:underline data-[mode=on]:decoration-1 data-[mode=on]:underline-offset-4'
			: 'data-[mode=on]:border-rule data-[mode=on]:bg-paper'),
		variant === 'primary' && (destructive
			? 'border-mark bg-mark text-paper hover:opacity-90 focus-visible:outline-mark'
			: 'border-accent bg-accent text-paper hover:border-accent-ink hover:bg-accent-ink focus-visible:outline-accent'),
		variant === 'secondary' && (destructive
			? 'border-rule bg-paper text-mark hover:border-mark/40 hover:bg-mark/5 focus-visible:border-mark focus-visible:outline-mark'
			: 'border-rule bg-paper text-muted hover:border-accent hover:text-accent-ink focus-visible:border-accent focus-visible:text-accent-ink focus-visible:outline-accent'),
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
