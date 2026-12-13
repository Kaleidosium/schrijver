import type { Attachment } from 'svelte/attachments';

export interface FootnotePopoverState {
	readonly trigger: HTMLElement;
	readonly content: HTMLElement;
	readonly reference: DOMRect;
}

const FOOTNOTE_GAP = 8;

/**
 * Places the footnote popover from its measured box: centred on the reference but
 * 1rem clear of each viewport edge, and above the reference only when it fits there.
 * The observer delivers the first size before paint and re-places on any resize.
 */
export function placeFootnotePopover(reference: DOMRect): Attachment<HTMLElement> {
	return (node) => {
		const observer = new ResizeObserver(() => {
			const margin = Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
			const { width, height } = node.getBoundingClientRect();
			const centredLeft = reference.left + reference.width / 2 - width / 2;
			const left = Math.max(margin, Math.min(window.innerWidth - margin - width, centredLeft));
			const above = reference.top - FOOTNOTE_GAP - height;
			node.style.left = `${left}px`;
			node.style.top = `${above >= 0 ? above : reference.bottom + FOOTNOTE_GAP}px`;
		});
		observer.observe(node);
		return () => observer.disconnect();
	};
}

export interface ReaderNavController {
	readonly attach: Attachment<HTMLDivElement>;
	cancelHide(): void;
	dismiss(): void;
}

export function createReaderNavController(options: {
	readonly popoverId: string;
	readonly getSession: () => string | undefined;
	readonly getPopover: () => FootnotePopoverState | null;
	readonly setPopover: (next: FootnotePopoverState | null) => void;
}): ReaderNavController {
	let hideTimer: ReturnType<typeof setTimeout> | undefined;

	const clearHideTimer = (): void => {
		if (hideTimer !== undefined) {
			clearTimeout(hideTimer);
			hideTimer = undefined;
		}
	};

	const clearDescribedBy = (popover: FootnotePopoverState | null): void => {
		if (popover?.trigger.getAttribute('aria-describedby') === options.popoverId) {
			popover.trigger.removeAttribute('aria-describedby');
		}
	};

	const setActivePopover = (next: FootnotePopoverState | null): void => {
		const previous = options.getPopover();
		if (previous && previous.trigger !== next?.trigger) {
			clearDescribedBy(previous);
		}
		if (next) {
			next.trigger.setAttribute('aria-describedby', options.popoverId);
		}
		options.setPopover(next);
	};

	const dismiss = (): void => {
		clearHideTimer();
		setActivePopover(null);
	};

	const scheduleHide = (): void => {
		clearHideTimer();
		hideTimer = setTimeout(() => {
			hideTimer = undefined;
			setActivePopover(null);
		}, 180);
	};

	const attach: Attachment<HTMLDivElement> = (node) => {
		const session = options.getSession();
		const highlights = new Map<ReturnType<typeof setTimeout>, HTMLElement>();

		const clearHighlights = (): void => {
			for (const [timer, target] of highlights) {
				clearTimeout(timer);
				target.classList.remove('footnote-target-highlight');
			}
			highlights.clear();
		};

		const showForRef = (refLink: HTMLAnchorElement): void => {
			clearHideTimer();
			if (options.getPopover()?.trigger === refLink) {
				return;
			}

			const href = refLink.getAttribute('href');
			if (!href?.startsWith('#')) {
				return;
			}

			const id = href.slice(1);
			const targetElement = node.querySelector<HTMLElement>(`#${CSS.escape(id)}`);
			if (!targetElement) {
				return;
			}

			const content = targetElement.cloneNode(true) as HTMLElement;
			for (const backref of content.querySelectorAll('[data-footnote-backref]')) {
				backref.remove();
			}

			setActivePopover({
				trigger: refLink,
				content,
				reference: refLink.getBoundingClientRect()
			});
		};

		const onPointerOver = (event: PointerEvent): void => {
			const refLink = (event.target as HTMLElement | null)?.closest<HTMLAnchorElement>(
				'a[data-footnote-ref]'
			);
			if (refLink) {
				showForRef(refLink);
			}
		};

		const onPointerOut = (event: PointerEvent): void => {
			const refLink = (event.target as HTMLElement | null)?.closest('a[data-footnote-ref]');
			if (refLink) {
				scheduleHide();
			}
		};

		const onFocusIn = (event: FocusEvent): void => {
			const refLink = (event.target as HTMLElement | null)?.closest<HTMLAnchorElement>(
				'a[data-footnote-ref]'
			);
			if (refLink) {
				showForRef(refLink);
			}
		};

		const onFocusOut = (event: FocusEvent): void => {
			const refLink = (event.target as HTMLElement | null)?.closest('a[data-footnote-ref]');
			if (refLink) {
				scheduleHide();
			}
		};

		const onScroll = (): void => {
			dismiss();
		};

		const onClick = (event: MouseEvent): void => {
			if (options.getSession() !== session) {
				return;
			}
			const link = (event.target as HTMLElement | null)?.closest('a');
			if (!link) {
				return;
			}

			const href = link.getAttribute('href');
			if (!href?.startsWith('#')) {
				return;
			}

			event.preventDefault();
			dismiss();
			const id = href.slice(1);
			const targetElement = node.querySelector<HTMLElement>(`#${CSS.escape(id)}`);
			if (targetElement) {
				// An explicit smooth scroll overrides the reduced-motion `scroll-behavior` reset.
				targetElement.scrollIntoView({
					behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
					block: 'nearest'
				});
				targetElement.classList.add('footnote-target-highlight');
				const clearHighlight = (): void => {
					highlights.delete(timer);
					targetElement.classList.remove('footnote-target-highlight');
				};
				const timer = setTimeout(clearHighlight, 600);
				highlights.set(timer, targetElement);
			}
		};

		node.addEventListener('pointerover', onPointerOver);
		node.addEventListener('pointerout', onPointerOut);
		node.addEventListener('focusin', onFocusIn);
		node.addEventListener('focusout', onFocusOut);
		node.addEventListener('scroll', onScroll, { passive: true });
		node.addEventListener('click', onClick);

		return () => {
			clearHighlights();
			dismiss();
			node.removeEventListener('pointerover', onPointerOver);
			node.removeEventListener('pointerout', onPointerOut);
			node.removeEventListener('focusin', onFocusIn);
			node.removeEventListener('focusout', onFocusOut);
			node.removeEventListener('scroll', onScroll);
			node.removeEventListener('click', onClick);
		};
	};

	return {
		attach,
		cancelHide: clearHideTimer,
		dismiss
	};
}
