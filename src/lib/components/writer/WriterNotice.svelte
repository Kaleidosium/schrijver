<script lang="ts">
	import { focusRing } from './writer-styles';

	/**
	 * One save or recovery notice: its message on the label line, then its actions as
	 * inline links in the same paragraph. The links are `<button>`s drawn as links, not
	 * on controls.
	 *
	 * Each link's 2px hover padding is cancelled by an equal negative margin, so link
	 * text sits where plain text would. The first link keeps its left margin: it starts
	 * `2xs` after the word space that ends the message.
	 */
	let {
		message,
		actions
	}: {
		readonly message: string;
		readonly actions: readonly { readonly label: string; readonly onclick: () => void }[];
	} = $props();
</script>

<p class="ps-label-edge font-sans text-step--1 font-normal text-ink">
	{message}
	{#each actions as action, index (action.label)}
		{#if index > 0}<span class="text-muted">&#32;·&#32;</span>{/if}<button
			type="button"
			class={[
				'cursor-pointer rounded-control px-0.5 font-normal text-accent-ink underline decoration-1 underline-offset-[0.2em] hover:bg-wash',
				index === 0 ? 'ms-2xs -me-0.5' : '-mx-0.5',
				focusRing
			]}
			onclick={action.onclick}
		>
			{action.label}
		</button>
	{/each}
</p>
