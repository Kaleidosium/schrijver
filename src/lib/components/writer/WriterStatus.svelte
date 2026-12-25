<script lang="ts">
	import { getFormatForDisplay } from '@tanstack/svelte-hotkeys';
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
		Strikethrough,
		type LucideIcon
	} from '@lucide/svelte';
	import type { ManuscriptStats, SelectionStats } from '#lib/writing.js';
	import { APP_SHORTCUTS, type HeadingLevel, type InlineFormat } from './writer-commands';
	import WriterButton from './WriterButton.svelte';
	import WriterIcon from './WriterIcon.svelte';
	import WriterMenuTrigger from './WriterMenuTrigger.svelte';
	import WriterMenuContent from './WriterMenuContent.svelte';
	import WriterMenuItem from './WriterMenuItem.svelte';
	import WriterSectionLabel from './WriterSectionLabel.svelte';
	import WriterSeparator from './WriterSeparator.svelte';
	import WriterTooltipContent from './WriterTooltipContent.svelte';
	const formatForDisplay = getFormatForDisplay();

	interface Props {
		readonly addNoteDisabled?: boolean | undefined;
		readonly disabled?: boolean | undefined;
		readonly wordCount: number;
		readonly getManuscriptStats: () => ManuscriptStats;
		readonly hasSelection?: boolean | undefined;
		readonly getSelectionStats: () => SelectionStats | undefined;
		readonly onAddAnnotation?: (() => void) | undefined;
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
		wordCount,
		getManuscriptStats,
		hasSelection = false,
		getSelectionStats,
		onAddAnnotation,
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
	const manuscriptStats = $derived(statsOpen ? getManuscriptStats() : undefined);
	const selectionStats = $derived(statsOpen ? getSelectionStats() : undefined);
	const wordCountLabel = $derived(
		`${wordCount.toLocaleString()} ${wordCount === 1 ? 'word' : 'words'}`
	);
</script>

<footer
	class="flex items-center justify-between gap-x-s border-t border-rule bg-page pt-3xs pr-[max(var(--spacing-bar-inset),env(safe-area-inset-right))] pb-[calc(var(--spacing-3xs)+env(safe-area-inset-bottom))] pl-[max(var(--spacing-bar-inset),env(safe-area-inset-left))] font-sans text-step--1 text-muted transition-opacity group-data-[focused=true]:opacity-35 group-data-[focused=true]:focus-within:opacity-100 group-data-[focused=true]:hover:opacity-100 print:hidden"
	aria-label="Formatting and manuscript statistics"
>
	<Tooltip.Provider delayDuration={400} skipDelayDuration={200}>
		<div
			class={[
				'fade-inline -m-3xs flex items-center gap-3xs overflow-x-auto overscroll-x-contain p-3xs scrollbar-none [&::-webkit-scrollbar]:hidden',
				disabled && 'opacity-40'
			]}
			inert={disabled}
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
							<WriterIcon icon={Heading} />
						</WriterMenuTrigger>
					{/snippet}
				</DropdownMenu.Trigger>
				<DropdownMenu.Portal>
					<WriterMenuContent compact side="top">
						<WriterMenuItem onclick={() => onToggleHeading(1)} kbd="#">
							<span class="text-[1.0732em] font-bold">Heading 1</span>
						</WriterMenuItem>
						<WriterMenuItem onclick={() => onToggleHeading(2)} kbd="##">
							<span class="text-[1em] font-semibold">Heading 2</span>
						</WriterMenuItem>
						<WriterMenuItem onclick={() => onToggleHeading(3)} kbd="###">
							<span class="text-[0.9512em] font-medium">Heading 3</span>
						</WriterMenuItem>
						<WriterMenuItem onclick={() => onToggleHeading(4)} kbd="####">
							<span class="text-[0.9268em]">Heading 4</span>
						</WriterMenuItem>
						<WriterMenuItem onclick={() => onToggleHeading(5)} kbd="#####">
							<span class="text-[0.9024em]">Heading 5</span>
						</WriterMenuItem>
						<WriterMenuItem onclick={() => onToggleHeading(6)} kbd="######">
							<span class="text-[0.878em]">Heading 6</span>
						</WriterMenuItem>
						<WriterSeparator kind="menu" />
						<WriterMenuItem onclick={() => onToggleHeading(0)}>
							<span class="text-[0.9268em] text-muted group-data-highlighted/item:text-ink">
								Body text
							</span>
						</WriterMenuItem>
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
				readonly label: string;
				readonly hint?: string | undefined;
				readonly onclick?: (() => void) | undefined;
				readonly disabled?: boolean | undefined;
				readonly icon: LucideIcon;
				readonly extraClass?: string | undefined;
				readonly btnLabel?: string | undefined;
			})}
				<Tooltip.Root>
					<Tooltip.Trigger>
						{#snippet child({ props: tooltipProps })}
							<WriterButton
								variant="quiet"
								{...tooltipProps}
								size={btnLabel ? 'control' : 'icon'}
								class={extraClass}
								type="button"
								aria-label={btnLabel ? undefined : label}
								disabled={btnDisabled}
								{onclick}
							>
								<WriterIcon {icon} kind={btnLabel ? 'inline' : 'alone'} />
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
				icon: List
			})}

			{@render toolBtn({
				label: 'Numbered list',
				hint: '1.',
				onclick: onToggleNumberedList,
				icon: ListOrdered
			})}

			{@render toolBtn({
				label: 'Task list',
				hint: '[ ]',
				onclick: onToggleTaskList,
				icon: ListTodo
			})}

			{@render toolBtn({
				label: 'Blockquote',
				hint: '>',
				onclick: onToggleBlockquote,
				icon: Quote
			})}

			<WriterSeparator kind="bar" />

			<!-- Group 2: Emphasis (Inline: Bold, Italic, Strikethrough) -->
			{@render toolBtn({
				label: 'Bold',
				hint: formatForDisplay('Mod+B'),
				extraClass: 'font-bold',
				onclick: () => onToggleFormat('**'),
				icon: Bold
			})}

			{@render toolBtn({
				label: 'Italic',
				hint: formatForDisplay('Mod+I'),
				extraClass: 'italic',
				onclick: () => onToggleFormat('*'),
				icon: Italic
			})}

			{@render toolBtn({
				label: 'Strikethrough',
				onclick: () => onToggleFormat('~~'),
				icon: Strikethrough
			})}

			<WriterSeparator kind="bar" />

			<!-- Group 3: Inserts & References (Link, Inline code, Code block, Footnote) -->
			{@render toolBtn({
				label: 'Link',
				hint: formatForDisplay('Mod+K'),
				onclick: onInsertLink,
				icon: LinkIcon
			})}

			{@render toolBtn({
				label: 'Inline code',
				hint: '`',
				onclick: () => onToggleFormat('`'),
				icon: Code
			})}

			{@render toolBtn({
				label: 'Code block',
				hint: '```',
				onclick: onInsertCodeBlock,
				icon: SquareCode
			})}

			{@render toolBtn({
				label: 'Footnote',
				hint: '[^1]',
				onclick: onInsertFootnote,
				icon: Asterisk
			})}

			<!-- Group 4: Note Annotation -->
			<WriterSeparator kind="bar" />

			{@render toolBtn({
				label: 'Add annotation to selection',
				hint: formatForDisplay(APP_SHORTCUTS.addNote),
				btnLabel: 'Add annotation',
				disabled: disabled || addNoteDisabled || !hasSelection,
				onclick: onAddAnnotation,
				icon: SquarePen
			})}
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
					aria-label={`${wordCountLabel}: manuscript statistics`}
				>
					<span class="tabular-nums">{wordCountLabel}</span>
				</WriterMenuTrigger>
			{/snippet}
		</Popover.Trigger>
		<Popover.Portal>
			<WriterMenuContent kind="popover" align="end" side="top" aria-label="Manuscript statistics">
				{#if manuscriptStats}
					<div class="mb-xs flex items-center justify-between border-b border-rule pb-2xs">
						<span class="font-medium text-ink">Statistics</span>
						<span class="flex items-center gap-1 text-step--1 font-medium text-muted tabular-nums">
							<WriterIcon icon={Clock} kind="inline" />
							{manuscriptStats.readingTime}
						</span>
					</div>

					<div class="grid grid-cols-2 gap-x-xs gap-y-2xs text-step--1">
						<div class="flex items-baseline justify-between">
							<span class="text-muted">Words</span>
							<span class="font-mono font-medium tabular-nums">
								{manuscriptStats.words.toLocaleString()}
							</span>
						</div>
						<div class="flex items-baseline justify-between">
							<span class="text-muted">Sentences</span>
							<span class="font-mono font-medium tabular-nums">
								{manuscriptStats.sentences.toLocaleString()}
							</span>
						</div>
						<div class="flex items-baseline justify-between">
							<span class="text-muted">Characters</span>
							<span class="font-mono font-medium tabular-nums">
								{manuscriptStats.characters.toLocaleString()}
							</span>
						</div>
						<div class="flex items-baseline justify-between">
							<span class="text-muted">Without spaces</span>
							<span class="font-mono font-medium tabular-nums">
								{manuscriptStats.charactersWithoutSpaces.toLocaleString()}
							</span>
						</div>
						<div class="flex items-baseline justify-between">
							<span class="text-muted">Paragraphs</span>
							<span class="font-mono font-medium tabular-nums">
								{manuscriptStats.paragraphs.toLocaleString()}
							</span>
						</div>
						<div class="flex items-baseline justify-between">
							<span class="text-muted">Tasks</span>
							<span class="font-mono font-medium tabular-nums">
								{#if manuscriptStats.tasks.total > 0}
									{manuscriptStats.tasks.completed}/{manuscriptStats.tasks.total}
								{:else}
									0
								{/if}
							</span>
						</div>
					</div>
				{/if}

				{#if selectionStats && (selectionStats.words > 0 || selectionStats.characters > 0)}
					<div class="mt-xs border-t border-rule pt-2xs">
						<WriterSectionLabel class="mb-3xs">Selection</WriterSectionLabel>
						<div class="grid grid-cols-2 gap-x-xs gap-y-2xs text-step--1">
							<div class="flex items-baseline justify-between">
								<span class="text-muted">Words</span>
								<span class="font-mono font-medium tabular-nums">
									{selectionStats.words.toLocaleString()}
								</span>
							</div>
							<div class="flex items-baseline justify-between">
								<span class="text-muted">Sentences</span>
								<span class="font-mono font-medium tabular-nums">
									{selectionStats.sentences.toLocaleString()}
								</span>
							</div>
							<div class="flex items-baseline justify-between">
								<span class="text-muted">Characters</span>
								<span class="font-mono font-medium tabular-nums">
									{selectionStats.characters.toLocaleString()}
								</span>
							</div>
							<div class="flex items-baseline justify-between">
								<span class="text-muted">Without spaces</span>
								<span class="font-mono font-medium tabular-nums">
									{selectionStats.charactersWithoutSpaces.toLocaleString()}
								</span>
							</div>
						</div>
					</div>
				{/if}
			</WriterMenuContent>
		</Popover.Portal>
	</Popover.Root>
</footer>
