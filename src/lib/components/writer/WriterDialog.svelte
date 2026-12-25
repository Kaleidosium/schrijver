<script lang="ts">
	import { Dialog } from 'bits-ui';
	import type { Snippet } from 'svelte';
	import type { Attachment } from 'svelte/attachments';

	interface Props {
		readonly open: boolean;
		readonly onOpenChange: (open: boolean) => void;
		readonly title: string;
		readonly description: Snippet;
		readonly descriptionHidden?: boolean;
		readonly children?: Snippet | undefined;
		readonly footer: Snippet;
		// Where focus starts. By default it is the footer's first button, the dismissal.
		readonly initialFocus?: HTMLElement | null;
		readonly onCloseAutoFocus?: ((event: Event) => void) | undefined;
	}

	let {
		open,
		onOpenChange,
		title,
		description,
		descriptionHidden = false,
		children,
		footer,
		initialFocus = null,
		onCloseAutoFocus
	}: Props = $props();

	let footerElement: HTMLElement | null = null;

	// The footer pins under a rule only while the content overflows, and the scroll
	// padding keeps a focused control clear of it. The footer sits directly in the
	// dialog content, which is the box that scrolls.
	const attachFooter: Attachment<HTMLElement> = (foot) => {
		footerElement = foot;
		const node = foot.parentElement;
		if (!node) {
			return;
		}
		// The body comes and goes with `children` while the dialog stays open, so
		// re-observe the content's children whenever it changes.
		void children;
		const measure = (): void => {
			// Both heights are rounded, so 1px past the box is rounding, not scrolling.
			node.toggleAttribute('data-overflowing', node.scrollHeight > node.clientHeight + 1);
			node.style.setProperty('--dialog-footer-size', `${foot.offsetHeight}px`);
		};
		// The observer first reports a frame later, and Tab can come before that.
		measure();
		const observer = new ResizeObserver(measure);
		observer.observe(node);
		for (const child of node.children) {
			observer.observe(child);
		}
		return () => observer.disconnect();
	};

	function focusStart(event: Event): void {
		const target = initialFocus ?? footerElement?.querySelector('button');
		if (target) {
			event.preventDefault();
			// The footer sits at the end of the content, so a scrolling focus would hide the title.
			target.focus({ preventScroll: true });
		}
	}
</script>

<Dialog.Root {open} {onOpenChange}>
	<Dialog.Portal>
		<Dialog.Overlay class="fixed inset-0 z-50 bg-ink/20 backdrop-blur-xs" />
		<Dialog.Content
			onOpenAutoFocus={focusStart}
			onCloseAutoFocus={(event) => onCloseAutoFocus?.(event)}
			class="fixed top-1/2 left-1/2 z-51 max-h-[min(38rem,calc(100svh-2rem))] w-[min(38rem,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 [scroll-padding-block-end:calc(var(--dialog-footer-size,0px)+3px)] overflow-auto overscroll-contain rounded-surface border border-rule bg-paper p-m font-sans text-ink shadow-modal outline-none"
		>
			<div>
				<Dialog.Title
					class="m-0 flex min-h-(--size-control) items-center text-step-2 font-bold text-pretty text-ink"
				>
					{title}
				</Dialog.Title>
				<Dialog.Description
					class={descriptionHidden ? 'sr-only' : 'mt-2xs text-step-0 leading-relaxed text-muted'}
				>
					{@render description()}
				</Dialog.Description>
			</div>
			{#if children}
				<div class="mt-s">{@render children()}</div>
			{/if}
			<div
				{@attach attachFooter}
				data-dialog-footer
				class="@container sticky -bottom-m mt-m -mb-m flex flex-wrap items-center justify-end gap-2xs bg-paper pb-m in-data-overflowing:border-t in-data-overflowing:border-rule in-data-overflowing:pt-2xs *:@max-[15rem]:w-full"
			>
				{@render footer()}
			</div>
		</Dialog.Content>
	</Dialog.Portal>
</Dialog.Root>
