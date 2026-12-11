<script lang="ts">
	import { formatForDisplay } from '@tanstack/svelte-hotkeys';
	import { DropdownMenu, Popover, Tooltip } from 'bits-ui';
	import {
		Asterisk,
		Bold,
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
	import WriterButton from './WriterButton.svelte';
	import WriterMenuTrigger from './WriterMenuTrigger.svelte';
	import WriterMenuContent from './WriterMenuContent.svelte';
	import WriterMenuItem from './WriterMenuItem.svelte';
	import WriterSectionLabel from './WriterSectionLabel.svelte';
	import WriterTooltipContent from './WriterTooltipContent.svelte';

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
	const wordCount = $derived(
		`${documentStats.words.toLocaleString()} ${documentStats.words === 1 ? 'word' : 'words'}`
	);
</script>

<footer
	class="flex min-h-[calc(var(--size-control)+0.5rem)] items-center justify-between gap-x-s border-t border-rule bg-page px-2xs py-1.5 font-sans text-step--1 text-muted transition-opacity duration-150 group-data-[focused=true]:opacity-35 group-data-[focused=true]:hover:opacity-100 group-data-[focused=true]:focus-within:opacity-100 min-[42.01rem]:px-[max(var(--spacing-s),calc((100vw-var(--max-width-shell))/2+var(--spacing-s)))]"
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
						<WriterMenuTrigger
							toolbar={false}
							compact
							{...triggerProps}
							type="button"
							aria-label="Heading options"
						>
							<Heading size={16} strokeWidth={2} aria-hidden="true" />
						</WriterMenuTrigger>
					{/snippet}
				</DropdownMenu.Trigger>
				<DropdownMenu.Portal>
					<WriterMenuContent compact side="top">
						<WriterMenuItem onclick={() => onToggleHeading(1)} kbd="#"><span class="text-[1.0732em] font-bold">Heading 1</span></WriterMenuItem>
						<WriterMenuItem onclick={() => onToggleHeading(2)} kbd="##"><span class="text-[1em] font-semibold">Heading 2</span></WriterMenuItem>
						<WriterMenuItem onclick={() => onToggleHeading(3)} kbd="###"><span class="text-[0.9512em] font-medium">Heading 3</span></WriterMenuItem>
						<WriterMenuItem onclick={() => onToggleHeading(4)} kbd="####"><span class="text-[0.9268em]">Heading 4</span></WriterMenuItem>
						<WriterMenuItem onclick={() => onToggleHeading(5)} kbd="#####"><span class="text-[0.9024em]">Heading 5</span></WriterMenuItem>
						<WriterMenuItem onclick={() => onToggleHeading(6)} kbd="######"><span class="text-[0.878em]">Heading 6</span></WriterMenuItem>
						<DropdownMenu.Separator class="mx-1.5 my-1.5 h-px bg-rule" />
						<WriterMenuItem onclick={() => onToggleHeading(0)}><span class="text-[0.9268em] text-muted group-data-highlighted/item:text-ink">Body text</span></WriterMenuItem>
					</WriterMenuContent>
				</DropdownMenu.Portal>
			</DropdownMenu.Root>

			{#snippet toolBtn({
				label,
				hint,
				onclick,
				disabled: btnDisabled = false,
				icon,
				extraClass = '',
				btnLabel
			}: {
				label: string;
				hint?: string | undefined;
				onclick?: (() => void) | undefined;
				disabled?: boolean | undefined;
				icon: import('svelte').Snippet;
				extraClass?: string | undefined;
				btnLabel?: string | undefined;
			})}
				<Tooltip.Root>
					<Tooltip.Trigger>
						{#snippet child({ props: tooltipProps })}
							<WriterButton variant="quiet"
								{...tooltipProps}
								size={btnLabel ? 'control' : 'icon'}
								class={extraClass}
								type="button"
								aria-label={btnLabel ? undefined : label}
								disabled={btnDisabled}
								{onclick}
							>
								{@render icon()}
								{#if btnLabel}
									<span>{btnLabel}</span>
								{/if}
							</WriterButton>
						{/snippet}
					</Tooltip.Trigger>
					<Tooltip.Portal>
						<WriterTooltipContent side="top" {label} kbd={hint} />
					</Tooltip.Portal>
				</Tooltip.Root>
			{/snippet}

			{@render toolBtn({
				label: 'Bullet list',
				hint: '-',
				onclick: onToggleBulletList,
				icon: listIcon
			})}
			{#snippet listIcon()}<List size={16} strokeWidth={2} aria-hidden="true" />{/snippet}

			{@render toolBtn({
				label: 'Numbered list',
				hint: '1.',
				onclick: onToggleNumberedList,
				icon: listOrdIcon
			})}
			{#snippet listOrdIcon()}<ListOrdered size={16} strokeWidth={2} aria-hidden="true" />{/snippet}

			{@render toolBtn({
				label: 'Task checklist',
				hint: '[ ]',
				onclick: onToggleTaskList,
				icon: taskIcon
			})}
			{#snippet taskIcon()}<ListTodo size={16} strokeWidth={2} aria-hidden="true" />{/snippet}

			{@render toolBtn({
				label: 'Blockquote',
				hint: '>',
				onclick: onToggleBlockquote,
				icon: quoteIcon
			})}
			{#snippet quoteIcon()}<Quote size={16} strokeWidth={2} aria-hidden="true" />{/snippet}

			<span class="mx-0.5 h-4 w-px bg-rule" aria-hidden="true"></span>

			<!-- Group 2: Emphasis (Inline: Bold, Italic, Strikethrough) -->
			{@render toolBtn({
				label: 'Bold',
				hint: formatForDisplay('Mod+B'),
				extraClass: 'font-bold',
				onclick: () => onToggleFormat('**'),
				icon: boldIcon
			})}
			{#snippet boldIcon()}<Bold size={16} strokeWidth={2.5} aria-hidden="true" />{/snippet}

			{@render toolBtn({
				label: 'Italic',
				hint: formatForDisplay('Mod+I'),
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
				hint: formatForDisplay('Mod+K'),
				onclick: onInsertLink,
				icon: linkIcon
			})}
			{#snippet linkIcon()}<LinkIcon size={16} strokeWidth={2} aria-hidden="true" />{/snippet}

			{@render toolBtn({
				label: 'Inline code',
				hint: '`',
				onclick: () => onToggleFormat('`'),
				icon: codeIcon
			})}
			{#snippet codeIcon()}<Code size={16} strokeWidth={2} aria-hidden="true" />{/snippet}

			{@render toolBtn({
				label: 'Code block',
				hint: '```',
				onclick: onInsertCodeBlock,
				icon: squareCodeIcon
			})}
			{#snippet squareCodeIcon()}<SquareCode size={16} strokeWidth={2} aria-hidden="true" />{/snippet}

			{@render toolBtn({
				label: 'Footnote',
				hint: '[^1]',
				onclick: onInsertFootnote,
				icon: footnoteIcon
			})}
			{#snippet footnoteIcon()}<Asterisk size={16} strokeWidth={2.2} aria-hidden="true" />{/snippet}

			<!-- Group 4: Note Annotation -->
			<span class="mx-1 h-4 w-px bg-rule" aria-hidden="true"></span>

			{@render toolBtn({
				label: 'Add annotation to selection',
				hint: formatForDisplay(APP_SHORTCUTS.addNote),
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
				<WriterMenuTrigger
					toolbar={false}
					{...triggerProps}
					type="button"
					aria-label={`${wordCount}: manuscript statistics`}
				>
					<span class="tabular-nums">{wordCount}</span>
				</WriterMenuTrigger>
			{/snippet}
		</Popover.Trigger>
		<Popover.Portal>
			<WriterMenuContent kind="popover" align="end" side="top">
				<div class="mb-3 flex items-center justify-between border-b border-rule pb-2.5">
					<span class="font-medium text-ink">Statistics</span>
					<span class="flex items-center gap-1 text-step--1 font-medium text-muted">
						<Clock size={12} aria-hidden="true" />
						{documentStats.readingTime}
					</span>
				</div>

				<div class="grid grid-cols-2 gap-x-3 gap-y-2 text-step--1">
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
						<WriterSectionLabel class="mb-1.5">Selection</WriterSectionLabel>
						<div class="grid grid-cols-2 gap-x-3 gap-y-1.5 text-step--1">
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
			</WriterMenuContent>
		</Popover.Portal>
	</Popover.Root>
</footer>

