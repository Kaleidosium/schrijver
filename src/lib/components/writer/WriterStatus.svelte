<script lang="ts">
	import { formatForDisplay } from '@tanstack/svelte-hotkeys';
	import { DropdownMenu, Popover, Tooltip } from 'bits-ui';
	import {
		Asterisk,
		Bold,
		ChevronDown,
		Clock,
		Code,
		Heading,
		Italic,
		Link as LinkIcon,
		List,
		ListOrdered,
		ListTodo,
		Quote,
		SquareCode,
		SquarePen,
		Strikethrough
	} from '@lucide/svelte';
	import type { DocumentStats, SelectionStats } from '#lib/writing.js';
	import { APP_SHORTCUTS, type HeadingLevel, type InlineFormat } from './writer-commands';

	interface Props {
		readonly addNoteDisabled?: boolean | undefined;
		readonly disabled?: boolean | undefined;
		readonly documentStats: DocumentStats;
		readonly selectionStats?: SelectionStats | undefined;
		readonly onAddAnnotation?: (() => void) | undefined;
		readonly onAddNote?: (() => void) | undefined;
		readonly onToggleFormat: (format: InlineFormat) => void;
		readonly onToggleHeading: (level: HeadingLevel) => void;
		readonly onToggleBlockquote: () => void;
		readonly onToggleBulletList: () => void;
		readonly onToggleNumberedList: () => void;
		readonly onToggleTaskList: () => void;
		readonly onInsertLink: () => void;
		readonly onInsertCodeBlock: () => void;
		readonly onInsertFootnote: () => void;
	}

	const {
		addNoteDisabled = false,
		disabled = false,
		documentStats,
		selectionStats,
		onAddAnnotation,
		onAddNote,
		onToggleFormat,
		onToggleHeading,
		onToggleBlockquote,
		onToggleBulletList,
		onToggleNumberedList,
		onToggleTaskList,
		onInsertLink,
		onInsertCodeBlock,
		onInsertFootnote
	}: Props = $props();

	let statsOpen = $state(false);
	const hasSelection = $derived(
		Boolean(selectionStats && (selectionStats.words > 0 || selectionStats.characters > 0))
	);
</script>

<footer
	class="flex min-h-[calc(var(--size-control)+0.5rem)] items-center justify-between gap-x-s border-t border-rule bg-page/92 px-2xs py-1.5 font-sans text-[0.78rem] text-muted backdrop-blur-md transition-opacity duration-150 group-data-[focused=true]:opacity-35 group-data-[focused=true]:hover:opacity-100 group-data-[focused=true]:focus-within:opacity-100 min-[42.01rem]:px-[max(var(--spacing-s),calc((100vw-var(--max-width-shell))/2+var(--spacing-s)))]"
	aria-label="Formatting and manuscript statistics"
>
	<Tooltip.Provider delayDuration={400} skipDelayDuration={200}>
		<div
			class={[
				"flex items-center gap-0.5 overflow-x-auto overscroll-x-contain scrollbar-none [&::-webkit-scrollbar]:hidden",
				disabled && "pointer-events-none opacity-40 select-none"
			]}
			aria-disabled={disabled}
		>
			<!-- Group 1: Structure (Blocks: Headings, Lists, Blockquote) -->
			<DropdownMenu.Root>
				<DropdownMenu.Trigger>
					{#snippet child({ props: triggerProps })}
						<button
							{...triggerProps}
							class="group flex h-7 min-h-7 shrink-0 cursor-pointer items-center gap-0.5 rounded border border-transparent bg-transparent px-1.5 text-[0.78rem] font-medium leading-none text-muted transition-colors select-none hover:border-rule hover:bg-paper hover:text-accent-ink focus-visible:border-rule focus-visible:bg-paper focus-visible:text-accent-ink focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-1 data-[state=open]:border-rule data-[state=open]:bg-paper data-[state=open]:text-accent-ink"
							type="button"
							aria-label="Heading options"
						>
							<Heading size={16} strokeWidth={2} aria-hidden="true" />
							<ChevronDown size={12} class="opacity-60 transition-transform duration-150 group-data-[state=open]:rotate-180" aria-hidden="true" />
						</button>
					{/snippet}
				</DropdownMenu.Trigger>
				<DropdownMenu.Portal>
					<DropdownMenu.Content
						align="start"
						collisionPadding={8}
						side="top"
						sideOffset={12}
						class="z-50 min-w-48 rounded-md border border-rule bg-paper/98 px-1 py-1.5 font-sans text-[0.78rem] text-ink shadow-[0_8px_24px_rgba(0,0,0,0.06),0_2px_6px_rgba(0,0,0,0.03)] backdrop-blur-md outline-none"
					>
						<DropdownMenu.Item
							class="flex min-h-8 cursor-pointer items-center justify-between gap-4 rounded px-1 py-1 select-none outline-none hover:bg-page focus:bg-page data-highlighted:bg-page"
							onclick={() => onToggleHeading(1)}
						>
							<span class="font-bold text-[0.88rem]">Heading 1</span>
							<kbd class="rounded border border-rule/80 bg-page px-1.5 py-0.5 font-mono text-[0.70rem] font-medium text-muted shadow-[0_1px_0_rgba(0,0,0,0.04)]">#</kbd>
						</DropdownMenu.Item>
						<DropdownMenu.Item
							class="flex min-h-8 cursor-pointer items-center justify-between gap-4 rounded px-1 py-1 select-none outline-none hover:bg-page focus:bg-page data-highlighted:bg-page"
							onclick={() => onToggleHeading(2)}
						>
							<span class="font-semibold text-[0.82rem]">Heading 2</span>
							<kbd class="rounded border border-rule/80 bg-page px-1.5 py-0.5 font-mono text-[0.70rem] font-medium text-muted shadow-[0_1px_0_rgba(0,0,0,0.04)]">##</kbd>
						</DropdownMenu.Item>
						<DropdownMenu.Item
							class="flex min-h-8 cursor-pointer items-center justify-between gap-4 rounded px-1 py-1 select-none outline-none hover:bg-page focus:bg-page data-highlighted:bg-page"
							onclick={() => onToggleHeading(3)}
						>
							<span class="font-medium text-[0.78rem]">Heading 3</span>
							<kbd class="rounded border border-rule/80 bg-page px-1.5 py-0.5 font-mono text-[0.70rem] font-medium text-muted shadow-[0_1px_0_rgba(0,0,0,0.04)]">###</kbd>
						</DropdownMenu.Item>
						<DropdownMenu.Item
							class="flex min-h-8 cursor-pointer items-center justify-between gap-4 rounded px-1 py-1 select-none outline-none hover:bg-page focus:bg-page data-highlighted:bg-page"
							onclick={() => onToggleHeading(4)}
						>
							<span class="text-[0.76rem]">Heading 4</span>
							<kbd class="rounded border border-rule/80 bg-page px-1.5 py-0.5 font-mono text-[0.70rem] font-medium text-muted shadow-[0_1px_0_rgba(0,0,0,0.04)]">####</kbd>
						</DropdownMenu.Item>
						<DropdownMenu.Item
							class="flex min-h-8 cursor-pointer items-center justify-between gap-4 rounded px-1 py-1 select-none outline-none hover:bg-page focus:bg-page data-highlighted:bg-page"
							onclick={() => onToggleHeading(5)}
						>
							<span class="text-[0.74rem]">Heading 5</span>
							<kbd class="rounded border border-rule/80 bg-page px-1.5 py-0.5 font-mono text-[0.70rem] font-medium text-muted shadow-[0_1px_0_rgba(0,0,0,0.04)]">#####</kbd>
						</DropdownMenu.Item>
						<DropdownMenu.Item
							class="flex min-h-8 cursor-pointer items-center justify-between gap-4 rounded px-1 py-1 select-none outline-none hover:bg-page focus:bg-page data-highlighted:bg-page"
							onclick={() => onToggleHeading(6)}
						>
							<span class="text-[0.72rem]">Heading 6</span>
							<kbd class="rounded border border-rule/80 bg-page px-1.5 py-0.5 font-mono text-[0.70rem] font-medium text-muted shadow-[0_1px_0_rgba(0,0,0,0.04)]">######</kbd>
						</DropdownMenu.Item>
						<DropdownMenu.Separator class="mx-1.5 my-1.5 h-px bg-rule" />
						<DropdownMenu.Item
							class="flex min-h-8 cursor-pointer items-center justify-between gap-4 rounded px-1 py-1 select-none outline-none hover:bg-page focus:bg-page data-highlighted:bg-page"
							onclick={() => onToggleHeading(0)}
						>
							<span class="text-[0.76rem] text-muted">Body text</span>
						</DropdownMenu.Item>
					</DropdownMenu.Content>
				</DropdownMenu.Portal>
			</DropdownMenu.Root>

			{#snippet toolBtn({
				label,
				shortcut,
				onclick,
				disabled: btnDisabled = false,
				icon,
				extraClass = '',
				btnLabel
			}: {
				label: string;
				shortcut?: string | undefined;
				onclick?: (() => void) | undefined;
				disabled?: boolean | undefined;
				icon: import('svelte').Snippet;
				extraClass?: string | undefined;
				btnLabel?: string | undefined;
			})}
				<Tooltip.Root>
					<Tooltip.Trigger>
						{#snippet child({ props: tooltipProps })}
							<button
								{...tooltipProps}
								class={[
									'flex h-7 min-h-7 shrink-0 cursor-pointer items-center justify-center rounded border border-transparent bg-transparent leading-none text-muted transition-colors select-none hover:border-rule hover:bg-paper hover:text-accent-ink focus-visible:border-rule focus-visible:bg-paper focus-visible:text-accent-ink focus-visible:outline-2 focus-visible:outline-accent disabled:pointer-events-none disabled:opacity-40',
									btnLabel ? 'gap-1.5 px-2 text-[0.78rem] font-medium' : 'w-7 text-[0.80rem]',
									extraClass
								]}
								type="button"
								aria-label={label}
								disabled={btnDisabled}
								{onclick}
							>
								{@render icon()}
								{#if btnLabel}
									<span>{btnLabel}</span>
								{/if}
							</button>
						{/snippet}
					</Tooltip.Trigger>
					<Tooltip.Portal>
						<Tooltip.Content
							side="top"
							sideOffset={12}
							class="z-50 flex items-center gap-2 rounded-md border border-rule bg-paper/98 px-2.5 py-1.5 font-sans text-[0.74rem] text-ink shadow-[0_4px_12px_rgba(0,0,0,0.06)] select-none outline-none backdrop-blur-md"
						>
							<span>{label}</span>
							{#if shortcut}
								<kbd class="rounded border border-rule/80 bg-page px-1.5 py-0.5 font-mono text-[0.70rem] font-medium tracking-wide text-muted shadow-[0_1px_0_rgba(0,0,0,0.04)]">
									{formatForDisplay(shortcut)}
								</kbd>
							{/if}
						</Tooltip.Content>
					</Tooltip.Portal>
				</Tooltip.Root>
			{/snippet}

			{@render toolBtn({
				label: 'Bullet list',
				shortcut: '-',
				onclick: onToggleBulletList,
				icon: listIcon
			})}
			{#snippet listIcon()}<List size={16} strokeWidth={2} aria-hidden="true" />{/snippet}

			{@render toolBtn({
				label: 'Numbered list',
				shortcut: '1.',
				onclick: onToggleNumberedList,
				icon: listOrdIcon
			})}
			{#snippet listOrdIcon()}<ListOrdered size={16} strokeWidth={2} aria-hidden="true" />{/snippet}

			{@render toolBtn({
				label: 'Task checklist',
				shortcut: '[ ]',
				onclick: onToggleTaskList,
				icon: taskIcon
			})}
			{#snippet taskIcon()}<ListTodo size={16} strokeWidth={2} aria-hidden="true" />{/snippet}

			{@render toolBtn({
				label: 'Blockquote',
				shortcut: '>',
				onclick: onToggleBlockquote,
				icon: quoteIcon
			})}
			{#snippet quoteIcon()}<Quote size={16} strokeWidth={2} aria-hidden="true" />{/snippet}

			<span class="mx-0.5 h-4 w-px bg-rule" aria-hidden="true"></span>

			<!-- Group 2: Emphasis (Inline: Bold, Italic, Strikethrough) -->
			{@render toolBtn({
				label: 'Bold',
				shortcut: 'Mod+B',
				extraClass: 'font-bold',
				onclick: () => onToggleFormat('**'),
				icon: boldIcon
			})}
			{#snippet boldIcon()}<Bold size={16} strokeWidth={2.5} aria-hidden="true" />{/snippet}

			{@render toolBtn({
				label: 'Italic',
				shortcut: 'Mod+I',
				extraClass: 'italic',
				onclick: () => onToggleFormat('*'),
				icon: italicIcon
			})}
			{#snippet italicIcon()}<Italic size={16} strokeWidth={2.5} aria-hidden="true" />{/snippet}

			{@render toolBtn({
				label: 'Strikethrough',
				onclick: () => onToggleFormat('~~'),
				icon: strikeIcon
			})}
			{#snippet strikeIcon()}<Strikethrough size={16} strokeWidth={2.2} aria-hidden="true" />{/snippet}

			<span class="mx-0.5 h-4 w-px bg-rule" aria-hidden="true"></span>

			<!-- Group 3: Inserts & References (Link, Inline code, Code block, Footnote) -->
			{@render toolBtn({
				label: 'Link',
				shortcut: 'Mod+K',
				onclick: onInsertLink,
				icon: linkIcon
			})}
			{#snippet linkIcon()}<LinkIcon size={16} strokeWidth={2} aria-hidden="true" />{/snippet}

			{@render toolBtn({
				label: 'Inline code',
				shortcut: '`',
				onclick: () => onToggleFormat('`'),
				icon: codeIcon
			})}
			{#snippet codeIcon()}<Code size={16} strokeWidth={2} aria-hidden="true" />{/snippet}

			{@render toolBtn({
				label: 'Code block',
				shortcut: '```',
				onclick: onInsertCodeBlock,
				icon: squareCodeIcon
			})}
			{#snippet squareCodeIcon()}<SquareCode size={16} strokeWidth={2} aria-hidden="true" />{/snippet}

			{@render toolBtn({
				label: 'Footnote',
				shortcut: '[^1]',
				onclick: onInsertFootnote,
				icon: footnoteIcon
			})}
			{#snippet footnoteIcon()}<Asterisk size={16} strokeWidth={2.2} aria-hidden="true" />{/snippet}

			<!-- Group 4: Note Annotation -->
			<span class="mx-1 h-4 w-px bg-rule" aria-hidden="true"></span>

			{@render toolBtn({
				label: hasSelection ? 'Add annotation to selection' : 'Select text to annotate',
				shortcut: APP_SHORTCUTS.addNote,
				btnLabel: 'Add annotation',
				disabled: disabled || addNoteDisabled || !hasSelection,
				onclick: onAddAnnotation ?? onAddNote,
				icon: noteIcon
			})}
			{#snippet noteIcon()}<SquarePen size={16} strokeWidth={2} aria-hidden="true" />{/snippet}
		</div>
	</Tooltip.Provider>

	<!-- Statistics Popover Trigger (Right Side) -->
	<Popover.Root bind:open={statsOpen}>
		<Popover.Trigger>
			{#snippet child({ props: triggerProps })}
				<button
					{...triggerProps}
					class="flex h-7 min-h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded border border-transparent bg-transparent px-2.5 text-[0.78rem] font-medium text-muted transition-colors select-none hover:border-rule hover:bg-paper hover:text-accent-ink focus-visible:border-rule focus-visible:bg-paper focus-visible:text-accent-ink focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-1"
					type="button"
					aria-label="Show manuscript statistics"
				>
					<span class="tabular-nums">{documentStats.words.toLocaleString()} {documentStats.words === 1 ? 'word' : 'words'}</span>
					<ChevronDown size={12} class={['transition-transform duration-150', statsOpen && 'rotate-180']} aria-hidden="true" />
				</button>
			{/snippet}
		</Popover.Trigger>
		<Popover.Portal>
			<Popover.Content
				align="end"
				side="top"
				sideOffset={12}
				class="z-50 w-72 max-w-[calc(100vw-1.5rem)] rounded-md border border-rule bg-paper/98 p-4 font-sans text-[0.78rem] text-ink shadow-[0_12px_32px_rgba(0,0,0,0.08),0_2px_6px_rgba(0,0,0,0.03)] backdrop-blur-md outline-none"
			>
				<div class="mb-3 flex items-center justify-between border-b border-rule pb-2.5">
					<span class="font-medium text-ink">Statistics</span>
					<span class="flex items-center gap-1 text-[0.72rem] font-medium text-accent-ink">
						<Clock size={12} aria-hidden="true" />
						{documentStats.readingTime}
					</span>
				</div>

				<div class="grid grid-cols-2 gap-x-3 gap-y-2 text-[0.76rem]">
					<div class="flex items-baseline justify-between">
						<span class="text-muted">Words</span>
						<span class="font-mono font-medium tabular-nums">{documentStats.words.toLocaleString()}</span>
					</div>
					<div class="flex items-baseline justify-between">
						<span class="text-muted">Sentences</span>
						<span class="font-mono font-medium tabular-nums">{documentStats.sentences.toLocaleString()}</span>
					</div>
					<div class="flex items-baseline justify-between">
						<span class="text-muted">Characters</span>
						<span class="font-mono font-medium tabular-nums">{documentStats.characters.toLocaleString()}</span>
					</div>
					<div class="flex items-baseline justify-between">
						<span class="text-muted">Without spaces</span>
						<span class="font-mono font-medium tabular-nums">{documentStats.charactersWithoutSpaces.toLocaleString()}</span>
					</div>
					<div class="flex items-baseline justify-between">
						<span class="text-muted">Paragraphs</span>
						<span class="font-mono font-medium tabular-nums">{documentStats.paragraphs.toLocaleString()}</span>
					</div>
					<div class="flex items-baseline justify-between">
						<span class="text-muted">Tasks</span>
						<span class="font-mono font-medium tabular-nums">
							{#if documentStats.tasks.total > 0}
								{documentStats.tasks.completed}/{documentStats.tasks.total}
							{:else}
								0
							{/if}
						</span>
					</div>
				</div>

				{#if selectionStats && (selectionStats.words > 0 || selectionStats.characters > 0)}
					<div class="mt-3 border-t border-rule pt-2.5">
						<div class="mb-1.5 text-[0.68rem] font-semibold tracking-wider text-muted uppercase">Selection</div>
						<div class="grid grid-cols-2 gap-x-3 gap-y-1.5 text-[0.74rem]">
							<div class="flex items-baseline justify-between">
								<span class="text-muted">Words</span>
								<span class="font-mono font-medium tabular-nums">{selectionStats.words.toLocaleString()}</span>
							</div>
							<div class="flex items-baseline justify-between">
								<span class="text-muted">Sentences</span>
								<span class="font-mono font-medium tabular-nums">{selectionStats.sentences.toLocaleString()}</span>
							</div>
							<div class="flex items-baseline justify-between">
								<span class="text-muted">Characters</span>
								<span class="font-mono font-medium tabular-nums">{selectionStats.characters.toLocaleString()}</span>
							</div>
							<div class="flex items-baseline justify-between">
								<span class="text-muted">Without spaces</span>
								<span class="font-mono font-medium tabular-nums">{selectionStats.charactersWithoutSpaces.toLocaleString()}</span>
							</div>
						</div>
					</div>
				{/if}
			</Popover.Content>
		</Popover.Portal>
	</Popover.Root>
</footer>

