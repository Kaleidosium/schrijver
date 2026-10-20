<script lang="ts">
	import { formatForDisplay } from '@tanstack/svelte-hotkeys';
	import { DropdownMenu, Toolbar, Tooltip } from 'bits-ui';
	import { ChevronDown, RotateCcw } from '@lucide/svelte';
	import { APP_SHORTCUTS } from './writer-commands';
	import type { FocusScope, PartOfSpeech, ReviewCheck, ToolStatus } from './writer-types';

	interface Props {
		readonly actionBarOpen: boolean;
		readonly actionStatus: string;
		readonly clipboardStatus: string;
		readonly syntaxStatus: ToolStatus;
		readonly styleStatus: ToolStatus;
		readonly onRetrySyntax: () => void;
		readonly onRetryStyle: () => void;
		readonly canJumpToEnd?: boolean;
		readonly canJumpToTop?: boolean;
		readonly canRedo?: boolean;
		readonly canSelectAll?: boolean;
		readonly canUndo?: boolean;
		readonly focusMode: boolean;
		readonly focusScope: FocusScope;
		readonly hasSelection?: boolean;
		readonly hemingwayMode: boolean;
		readonly notesOpen: boolean;
		readonly onActionBarToggle: () => void;
		readonly onClearFormatting: () => void;
		readonly onCopy: () => void;
		readonly onCut: () => void;
		readonly onDelete: () => void;
		readonly onFocusModeChange: (enabled: boolean) => void;
		readonly onFocusScopeChange: (scope: string) => void;
		readonly onGuideOpen: () => void;
		readonly onHemingwayModeChange: (enabled: boolean) => void;
		readonly onJumpToEnd: () => void;
		readonly onJumpToTop: () => void;
		readonly onNotesOpenChange: (enabled: boolean) => void;
		readonly onNew: () => void;
		readonly onOpen: () => Promise<void> | void;
		readonly onOutlineOpenChange: (enabled: boolean) => void;
		readonly onPaste: () => void;
		readonly onReaderModeToggle: () => void;
		readonly onRedo: () => void;
		readonly onReviewCheckChange: (check: ReviewCheck, enabled: boolean) => Promise<void> | void;
		readonly onReviewModeChange: (enabled: boolean) => Promise<void> | void;
		readonly onSave: () => Promise<unknown> | void;
		readonly onSaveAs: () => Promise<unknown> | void;
		readonly onSearch: () => void;
		readonly onSelectAll: () => void;
		readonly onSyntaxModeChange: (enabled: boolean) => Promise<void> | void;
		readonly onSyntaxPartChange: (part: PartOfSpeech, enabled: boolean) => void;
		readonly onTypewriterModeChange: (enabled: boolean) => void;
		readonly onUndo: () => void;
		readonly onZoomIn: () => void;
		readonly onZoomOut: () => void;
		readonly onZoomReset: () => void;
		readonly outlineOpen: boolean;
		readonly readerMode: boolean;
		readonly reviewChecks: Record<ReviewCheck, boolean>;
		readonly reviewMode: boolean;
		readonly searchOpen?: boolean;
		readonly syntaxMode: boolean;
		readonly syntaxParts: Record<PartOfSpeech, boolean>;
		readonly typewriterMode: boolean;
	}

	const syntaxOptions = [
		{ part: 'Adjective', label: 'Adjectives', className: 'text-syntax-adjective' },
		{ part: 'Noun', label: 'Nouns', className: 'text-syntax-noun' },
		{ part: 'Adverb', label: 'Adverbs', className: 'text-syntax-adverb' },
		{ part: 'Verb', label: 'Verbs', className: 'text-syntax-verb' },
		{ part: 'Conjunction', label: 'Conjunctions', className: 'text-syntax-conjunction' }
	] as const satisfies readonly { part: PartOfSpeech; label: string; className: string }[];
	const reviewOptions = [
		{ check: 'weasel', label: 'Weasel words' },
		{ check: 'illusion', label: 'Repeated words' },
		{ check: 'so', label: 'Starts with "so"' },
		{ check: 'thereIs', label: '"There is" or "there are"' },
		{ check: 'passive', label: 'Passive voice' },
		{ check: 'adverb', label: 'Weak adverbs' },
		{ check: 'tooWordy', label: 'Wordy phrases' },
		{ check: 'cliches', label: 'Clichés' },
		{ check: 'eprime', label: 'E-Prime' }
	] as const satisfies readonly { check: ReviewCheck; label: string }[];

	const {
		actionBarOpen,
		actionStatus,
		clipboardStatus,
		syntaxStatus,
		styleStatus,
		onRetrySyntax,
		onRetryStyle,
		canJumpToEnd = false,
		canJumpToTop = false,
		canRedo = false,
		canSelectAll = false,
		canUndo = false,
		focusMode,
		focusScope,
		hasSelection = false,
		hemingwayMode,
		notesOpen,
		onActionBarToggle,
		onClearFormatting,
		onCopy,
		onCut,
		onDelete,
		onFocusModeChange,
		onFocusScopeChange,
		onGuideOpen,
		onHemingwayModeChange,
		onJumpToEnd,
		onJumpToTop,
		onNew,
		onNotesOpenChange,
		onOpen,
		onOutlineOpenChange,
		onPaste,
		onReaderModeToggle,
		onRedo,
		onReviewCheckChange,
		onReviewModeChange,
		onSave,
		onSaveAs,
		onSearch,
		onSelectAll,
		onSyntaxModeChange,
		onSyntaxPartChange,
		onTypewriterModeChange,
		onUndo,
		onZoomIn,
		onZoomOut,
		onZoomReset,
		outlineOpen,
		readerMode,
		reviewChecks,
		reviewMode,
		searchOpen = false,
		syntaxMode,
		syntaxParts,
		typewriterMode
	}: Props = $props();

	let fileMenuOpen = $state(false);
	let editMenuOpen = $state(false);
	let viewMenuOpen = $state(false);
	let focusMenuOpen = $state(false);
	let syntaxMenuOpen = $state(false);
	let styleMenuOpen = $state(false);
	let syntaxButton = $state<HTMLButtonElement | null>(null);
	let styleButton = $state<HTMLButtonElement | null>(null);

	function setSyntaxMenuOpen(open: boolean): void {
		const failed = syntaxStatus.kind === 'failed';
		syntaxMenuOpen = open && !failed;
		if (open && failed) {
			syntaxButton?.focus({ preventScroll: true });
			onRetrySyntax();
		}
	}

	function setStyleMenuOpen(open: boolean): void {
		const failed = styleStatus.kind === 'failed';
		styleMenuOpen = open && !failed;
		if (open && failed) {
			styleButton?.focus({ preventScroll: true });
			onRetryStyle();
		}
	}

	const clipboardLabel = $derived(
		clipboardStatus.includes('context changed') ? 'Cancelled' :
		clipboardStatus.includes('failed:') ? 'Failed' :
		clipboardStatus === 'Clipboard is empty.' ? 'Empty' :
		clipboardStatus.includes('restricted') ? 'Read only' :
		clipboardStatus === 'Reading clipboard…' ? 'Reading…' :
		clipboardStatus === 'Copying…' ? 'Copying…' : ''
	);
	const feedbackIssue = $derived(
		syntaxStatus.kind === 'failed' || styleStatus.kind === 'failed' ||
		/failed:|cancelled|context changed|empty|restricted/.test(clipboardStatus)
	);
</script>

<header
	class="flex min-h-[calc(var(--size-control)+0.5rem)] items-center justify-between border-b border-rule bg-page/92 px-2xs py-1.5 font-sans text-muted backdrop-blur-md transition-opacity duration-150 group-data-[focused=true]:opacity-35 group-data-[focused=true]:hover:opacity-100 group-data-[focused=true]:focus-within:opacity-100 min-[42.01rem]:px-[max(var(--spacing-s),calc((100vw-var(--max-width-shell))/2+var(--spacing-s)))]"
	aria-label="Writing controls"
	style:opacity={feedbackIssue ? 1 : undefined}
	style:transition={feedbackIssue ? 'none' : undefined}
>
	<!-- Menu focus scopes can restore a tooltip trigger during setup; the menu owns hints until closed. -->
	<Tooltip.Provider
		delayDuration={400}
		skipDelayDuration={200}
		disabled={fileMenuOpen || editMenuOpen || viewMenuOpen || focusMenuOpen || syntaxMenuOpen || styleMenuOpen}
	>
		<!-- Keep keyboard focus rings inside the scroller without changing the toolbar bounds. -->
		<Toolbar.Root
			class="-m-1 flex w-[calc(100%+0.5rem)] flex-nowrap items-center gap-1 overflow-x-auto overscroll-x-contain p-1 scrollbar-none [&::-webkit-scrollbar]:hidden"
			loop={false}
		>
			<!-- LEFT CLUSTER: File, Edit, View, Outline, Notes -->

			<!-- 1. File (Dropdown Menu containing New, Open, Save, Save as) -->
			<DropdownMenu.Root bind:open={fileMenuOpen}>
				<DropdownMenu.Trigger>
					{#snippet child({ props: triggerProps })}
						<Toolbar.Button
							{...triggerProps}
							aria-label="File"
							aria-describedby="writer-file-status"
							class="group flex h-7 min-h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded border border-transparent bg-transparent px-2 text-[0.78rem] font-medium leading-none text-muted transition-colors select-none hover:border-rule hover:bg-paper hover:text-accent-ink focus-visible:border-rule focus-visible:bg-paper focus-visible:text-accent-ink focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-1 data-[state=open]:border-rule data-[state=open]:bg-paper data-[state=open]:text-accent-ink"
							type="button"
						>
							<span>File</span>
							<ChevronDown size={14} class="opacity-70 transition-transform duration-150 group-data-[state=open]:rotate-180" aria-hidden="true" />
						</Toolbar.Button>
					{/snippet}
				</DropdownMenu.Trigger>
				<DropdownMenu.Portal>
					<DropdownMenu.Content
						align="start"
						collisionPadding={8}
						sticky="always"
						class="z-50 min-w-54 max-w-[calc(100vw-1rem)] rounded-md border border-rule bg-paper/98 px-1 py-1.5 font-sans text-[0.82rem] text-ink shadow-[0_8px_24px_rgba(0,0,0,0.06),0_2px_6px_rgba(0,0,0,0.03)] backdrop-blur-md outline-none"
						sideOffset={12}
					>
						{#if actionStatus}
							<p class="max-w-64 px-2 py-1 text-[0.75rem] leading-relaxed text-muted">{actionStatus}</p>
							<DropdownMenu.Separator class="mx-1.5 my-1.5 h-px bg-rule" />
						{/if}
						<DropdownMenu.Item
							class="flex min-h-8 cursor-pointer items-center justify-between gap-4 rounded px-1 py-1 select-none outline-none data-highlighted:bg-page data-highlighted:text-ink"
							onSelect={onNew}
						>
							<span>New manuscript</span>
							<kbd class="rounded border border-rule/80 bg-page px-1.5 py-0.5 font-mono text-[0.7rem] font-medium tracking-wide text-muted shadow-[0_1px_0_rgba(0,0,0,0.04)]">{formatForDisplay(APP_SHORTCUTS.newDocument)}</kbd>
						</DropdownMenu.Item>
						<DropdownMenu.Item
							class="flex min-h-8 cursor-pointer items-center justify-between gap-4 rounded px-1 py-1 select-none outline-none data-highlighted:bg-page data-highlighted:text-ink"
							onSelect={() => void onOpen()}
						>
							<span>Open folder</span>
							<kbd class="rounded border border-rule/80 bg-page px-1.5 py-0.5 font-mono text-[0.7rem] font-medium tracking-wide text-muted shadow-[0_1px_0_rgba(0,0,0,0.04)]">{formatForDisplay(APP_SHORTCUTS.open)}</kbd>
						</DropdownMenu.Item>
						<DropdownMenu.Item
							class="flex min-h-8 cursor-pointer items-center justify-between gap-4 rounded px-1 py-1 select-none outline-none data-highlighted:bg-page data-highlighted:text-ink"
							onSelect={() => void onSave()}
						>
							<span>Save manuscript</span>
							<kbd class="rounded border border-rule/80 bg-page px-1.5 py-0.5 font-mono text-[0.7rem] font-medium tracking-wide text-muted shadow-[0_1px_0_rgba(0,0,0,0.04)]">{formatForDisplay(APP_SHORTCUTS.save)}</kbd>
						</DropdownMenu.Item>
						<DropdownMenu.Item
							class="flex min-h-8 cursor-pointer items-center justify-between gap-4 rounded px-1 py-1 select-none outline-none data-highlighted:bg-page data-highlighted:text-ink"
							onSelect={() => void onSaveAs()}
						>
							<span>Save as…</span>
							<kbd class="rounded border border-rule/80 bg-page px-1.5 py-0.5 font-mono text-[0.7rem] font-medium tracking-wide text-muted shadow-[0_1px_0_rgba(0,0,0,0.04)]">{formatForDisplay(APP_SHORTCUTS.saveAs)}</kbd>
						</DropdownMenu.Item>
					</DropdownMenu.Content>
				</DropdownMenu.Portal>
			</DropdownMenu.Root>

			<!-- 2. Edit (Windows 11 Notepad-like Dropdown Menu) -->
			<DropdownMenu.Root bind:open={editMenuOpen}>
				<DropdownMenu.Trigger disabled={readerMode}>
					{#snippet child({ props: triggerProps })}
						<Toolbar.Button
							{...triggerProps}
							disabled={readerMode}
							aria-label="Edit"
							aria-describedby="writer-edit-status"
							class="group flex h-7 min-h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded border border-transparent bg-transparent px-2 text-[0.78rem] font-medium leading-none text-muted transition-colors select-none hover:border-rule hover:bg-paper hover:text-accent-ink focus-visible:border-rule focus-visible:bg-paper focus-visible:text-accent-ink focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-1 data-[state=open]:border-rule data-[state=open]:bg-paper data-[state=open]:text-accent-ink disabled:pointer-events-none disabled:opacity-40"
							type="button"
						>
							<span class="flex h-[26px] w-12 flex-col items-start justify-center">
								<span class="flex items-center gap-1.5 leading-3"><span>Edit</span><ChevronDown size={14} class="opacity-70 transition-transform duration-150 group-data-[state=open]:rotate-180" aria-hidden="true" /></span>
								<span aria-live="polite" class="block w-full shrink-0 whitespace-nowrap text-[0.65rem] font-normal leading-3"
									style:height={clipboardLabel ? '0.75rem' : '0'} title={clipboardStatus}><span aria-hidden="true">{clipboardLabel}</span><span id="writer-edit-status" aria-label="Clipboard status" class="sr-only">{clipboardStatus}</span></span>
							</span>
						</Toolbar.Button>
					{/snippet}
				</DropdownMenu.Trigger>
				<DropdownMenu.Portal>
					<DropdownMenu.Content
						align="start"
						collisionPadding={8}
						sticky="always"
						class="z-50 min-w-54 max-w-[calc(100vw-1rem)] rounded-md border border-rule bg-paper/98 px-1 py-1.5 font-sans text-[0.82rem] text-ink shadow-[0_8px_24px_rgba(0,0,0,0.06),0_2px_6px_rgba(0,0,0,0.03)] backdrop-blur-md outline-none"
						sideOffset={12}
					>
						{#if clipboardStatus}
							<p class="max-w-64 px-2 py-1 text-[0.75rem] leading-relaxed text-muted">{clipboardStatus}</p>
							<DropdownMenu.Separator class="mx-1.5 my-1.5 h-px bg-rule" />
						{/if}
						<DropdownMenu.Item
							disabled={!canUndo}
							class="flex min-h-8 cursor-pointer items-center justify-between gap-4 rounded px-1 py-1 select-none outline-none data-disabled:pointer-events-none data-disabled:opacity-35 data-highlighted:bg-page data-highlighted:text-ink"
							onSelect={onUndo}
						>
							<span>Undo</span>
							<kbd class="rounded border border-rule/80 bg-page px-1.5 py-0.5 font-mono text-[0.7rem] font-medium tracking-wide text-muted shadow-[0_1px_0_rgba(0,0,0,0.04)]">{formatForDisplay('Mod+Z')}</kbd>
						</DropdownMenu.Item>
						<DropdownMenu.Item
							disabled={!canRedo}
							class="flex min-h-8 cursor-pointer items-center justify-between gap-4 rounded px-1 py-1 select-none outline-none data-disabled:pointer-events-none data-disabled:opacity-35 data-highlighted:bg-page data-highlighted:text-ink"
							onSelect={onRedo}
						>
							<span>Redo</span>
							<kbd class="rounded border border-rule/80 bg-page px-1.5 py-0.5 font-mono text-[0.7rem] font-medium tracking-wide text-muted shadow-[0_1px_0_rgba(0,0,0,0.04)]">{formatForDisplay('Mod+Shift+Z')}</kbd>
						</DropdownMenu.Item>
						<DropdownMenu.Separator class="mx-1.5 my-1.5 h-px bg-rule" />
						<DropdownMenu.Item
							disabled={!hasSelection}
							class="flex min-h-8 cursor-pointer items-center justify-between gap-4 rounded px-1 py-1 select-none outline-none data-disabled:pointer-events-none data-disabled:opacity-35 data-highlighted:bg-page data-highlighted:text-ink"
							onSelect={onCut}
						>
							<span>Cut</span>
							<kbd class="rounded border border-rule/80 bg-page px-1.5 py-0.5 font-mono text-[0.7rem] font-medium tracking-wide text-muted shadow-[0_1px_0_rgba(0,0,0,0.04)]">{formatForDisplay('Mod+X')}</kbd>
						</DropdownMenu.Item>
						<DropdownMenu.Item
							disabled={!hasSelection}
							class="flex min-h-8 cursor-pointer items-center justify-between gap-4 rounded px-1 py-1 select-none outline-none data-disabled:pointer-events-none data-disabled:opacity-35 data-highlighted:bg-page data-highlighted:text-ink"
							onSelect={onCopy}
						>
							<span>Copy</span>
							<kbd class="rounded border border-rule/80 bg-page px-1.5 py-0.5 font-mono text-[0.7rem] font-medium tracking-wide text-muted shadow-[0_1px_0_rgba(0,0,0,0.04)]">{formatForDisplay('Mod+C')}</kbd>
						</DropdownMenu.Item>
						<DropdownMenu.Item
							class="flex min-h-8 cursor-pointer items-center justify-between gap-4 rounded px-1 py-1 select-none outline-none data-disabled:pointer-events-none data-disabled:opacity-35 data-highlighted:bg-page data-highlighted:text-ink"
							onSelect={onPaste}
						>
							<span>Paste</span>
							<kbd class="rounded border border-rule/80 bg-page px-1.5 py-0.5 font-mono text-[0.7rem] font-medium tracking-wide text-muted shadow-[0_1px_0_rgba(0,0,0,0.04)]">{formatForDisplay('Mod+V')}</kbd>
						</DropdownMenu.Item>
						<DropdownMenu.Item
							disabled={!hasSelection}
							class="flex min-h-8 cursor-pointer items-center justify-between gap-4 rounded px-1 py-1 select-none outline-none data-disabled:pointer-events-none data-disabled:opacity-35 data-highlighted:bg-page data-highlighted:text-ink"
							onSelect={onDelete}
						>
							<span>Delete</span>
							<kbd class="rounded border border-rule/80 bg-page px-1.5 py-0.5 font-mono text-[0.7rem] font-medium tracking-wide text-muted shadow-[0_1px_0_rgba(0,0,0,0.04)]">{formatForDisplay('Delete')}</kbd>
						</DropdownMenu.Item>
						<DropdownMenu.Item
							disabled={!hasSelection}
							class="flex min-h-8 cursor-pointer items-center justify-between gap-4 rounded px-1 py-1 select-none outline-none data-disabled:pointer-events-none data-disabled:opacity-35 data-highlighted:bg-page data-highlighted:text-ink"
							onSelect={onClearFormatting}
						>
							<span>Clear formatting</span>
						</DropdownMenu.Item>
						<DropdownMenu.Separator class="mx-1.5 my-1.5 h-px bg-rule" />
						<DropdownMenu.Item
							disabled={!canJumpToTop}
							class="flex min-h-8 cursor-pointer items-center justify-between gap-4 rounded px-1 py-1 select-none outline-none data-disabled:pointer-events-none data-disabled:opacity-35 data-highlighted:bg-page data-highlighted:text-ink"
							onSelect={onJumpToTop}
						>
							<span>Jump to beginning</span>
							<kbd class="rounded border border-rule/80 bg-page px-1.5 py-0.5 font-mono text-[0.7rem] font-medium tracking-wide text-muted shadow-[0_1px_0_rgba(0,0,0,0.04)]">{formatForDisplay('Mod+Home')}</kbd>
						</DropdownMenu.Item>
						<DropdownMenu.Item
							disabled={!canJumpToEnd}
							class="flex min-h-8 cursor-pointer items-center justify-between gap-4 rounded px-1 py-1 select-none outline-none data-disabled:pointer-events-none data-disabled:opacity-35 data-highlighted:bg-page data-highlighted:text-ink"
							onSelect={onJumpToEnd}
						>
							<span>Jump to end</span>
							<kbd class="rounded border border-rule/80 bg-page px-1.5 py-0.5 font-mono text-[0.7rem] font-medium tracking-wide text-muted shadow-[0_1px_0_rgba(0,0,0,0.04)]">{formatForDisplay('Mod+End')}</kbd>
						</DropdownMenu.Item>
						<DropdownMenu.Item
							disabled={!canSelectAll}
							class="flex min-h-8 cursor-pointer items-center justify-between gap-4 rounded px-1 py-1 select-none outline-none data-disabled:pointer-events-none data-disabled:opacity-35 data-highlighted:bg-page data-highlighted:text-ink"
							onSelect={onSelectAll}
						>
							<span>Select all</span>
							<kbd class="rounded border border-rule/80 bg-page px-1.5 py-0.5 font-mono text-[0.7rem] font-medium tracking-wide text-muted shadow-[0_1px_0_rgba(0,0,0,0.04)]">{formatForDisplay('Mod+A')}</kbd>
						</DropdownMenu.Item>
					</DropdownMenu.Content>
				</DropdownMenu.Portal>
			</DropdownMenu.Root>

			<!-- 3. View (Dropdown Menu containing Zoom and Action bar toggle) -->
			<DropdownMenu.Root bind:open={viewMenuOpen}>
				<DropdownMenu.Trigger>
					{#snippet child({ props: triggerProps })}
						<Toolbar.Button
							{...triggerProps}
							class="group flex h-7 min-h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded border border-transparent bg-transparent px-2 text-[0.78rem] font-medium leading-none text-muted transition-colors select-none hover:border-rule hover:bg-paper hover:text-accent-ink focus-visible:border-rule focus-visible:bg-paper focus-visible:text-accent-ink focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-1 data-[state=open]:border-rule data-[state=open]:bg-paper data-[state=open]:text-accent-ink"
							type="button"
						>
							<span>View</span>
							<ChevronDown size={14} class="opacity-70 transition-transform duration-150 group-data-[state=open]:rotate-180" aria-hidden="true" />
						</Toolbar.Button>
					{/snippet}
				</DropdownMenu.Trigger>
				<DropdownMenu.Portal>
					<DropdownMenu.Content
						align="start"
						collisionPadding={8}
						sticky="always"
						class="z-50 min-w-54 max-w-[calc(100vw-1rem)] rounded-md border border-rule bg-paper/98 px-1 py-1.5 font-sans text-[0.82rem] text-ink shadow-[0_8px_24px_rgba(0,0,0,0.06),0_2px_6px_rgba(0,0,0,0.03)] backdrop-blur-md outline-none"
						sideOffset={12}
					>
						<DropdownMenu.Item
							class="flex min-h-8 cursor-pointer items-center justify-between gap-4 rounded px-1 py-1 select-none outline-none data-highlighted:bg-page data-highlighted:text-ink"
							onSelect={onZoomIn}
						>
							<span>Zoom in</span>
							<kbd class="rounded border border-rule/80 bg-page px-1.5 py-0.5 font-mono text-[0.7rem] font-medium tracking-wide text-muted shadow-[0_1px_0_rgba(0,0,0,0.04)]">{formatForDisplay(APP_SHORTCUTS.zoomIn)}</kbd>
						</DropdownMenu.Item>
						<DropdownMenu.Item
							class="flex min-h-8 cursor-pointer items-center justify-between gap-4 rounded px-1 py-1 select-none outline-none data-highlighted:bg-page data-highlighted:text-ink"
							onSelect={onZoomOut}
						>
							<span>Zoom out</span>
							<kbd class="rounded border border-rule/80 bg-page px-1.5 py-0.5 font-mono text-[0.7rem] font-medium tracking-wide text-muted shadow-[0_1px_0_rgba(0,0,0,0.04)]">{formatForDisplay(APP_SHORTCUTS.zoomOut)}</kbd>
						</DropdownMenu.Item>
						<DropdownMenu.Item
							class="flex min-h-8 cursor-pointer items-center justify-between gap-4 rounded px-1 py-1 select-none outline-none data-highlighted:bg-page data-highlighted:text-ink"
							onSelect={onZoomReset}
						>
							<span>Restore default zoom</span>
							<kbd class="rounded border border-rule/80 bg-page px-1.5 py-0.5 font-mono text-[0.7rem] font-medium tracking-wide text-muted shadow-[0_1px_0_rgba(0,0,0,0.04)]">{formatForDisplay(APP_SHORTCUTS.zoomReset)}</kbd>
						</DropdownMenu.Item>
						<DropdownMenu.Separator class="mx-1.5 my-1.5 h-px bg-rule" />
						<DropdownMenu.CheckboxItem
							checked={readerMode}
							class="flex min-h-8 cursor-default items-center justify-between gap-4 rounded px-1 py-1 select-none outline-none data-highlighted:bg-page data-highlighted:text-ink"
							closeOnSelect={false}
							onCheckedChange={onReaderModeToggle}
						>
							{#snippet children({ checked })}
								<div class="flex items-center gap-2">
									<span class="w-4 shrink-0 text-center font-bold text-ink" aria-hidden="true">
										{checked ? '✓' : ''}
									</span>
									<span>Reader mode</span>
								</div>
								<kbd class="rounded border border-rule/80 bg-page px-1.5 py-0.5 font-mono text-[0.7rem] font-medium tracking-wide text-muted shadow-[0_1px_0_rgba(0,0,0,0.04)]">{formatForDisplay(APP_SHORTCUTS.preview)}</kbd>
							{/snippet}
						</DropdownMenu.CheckboxItem>
						<DropdownMenu.CheckboxItem
							checked={actionBarOpen}
							class="flex min-h-8 cursor-default items-center gap-2 rounded px-1 py-1 select-none outline-none data-highlighted:bg-page data-highlighted:text-ink"
							closeOnSelect={false}
							onCheckedChange={onActionBarToggle}
						>
							{#snippet children({ checked })}
								<span class="w-4 shrink-0 text-center font-bold text-ink" aria-hidden="true">
									{checked ? '✓' : ''}
								</span>
								<span>Action bar</span>
							{/snippet}
						</DropdownMenu.CheckboxItem>
					</DropdownMenu.Content>
				</DropdownMenu.Portal>
			</DropdownMenu.Root>

			<!-- 2. Outline (Toggle Button) -->
			<Tooltip.Root>
				<Tooltip.Trigger>
					{#snippet child({ props: tooltipProps })}
						<Toolbar.Button
							{...tooltipProps}
							aria-pressed={outlineOpen}
							class="flex h-7 min-h-7 shrink-0 cursor-pointer items-center rounded border border-transparent bg-transparent px-2 text-[0.78rem] font-medium leading-none text-muted transition-colors select-none hover:border-rule hover:bg-paper hover:text-accent-ink focus-visible:border-rule focus-visible:bg-paper focus-visible:text-accent-ink focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-1 data-[mode=on]:border-rule data-[mode=on]:bg-paper data-[mode=on]:text-accent-ink"
							data-mode={outlineOpen ? 'on' : 'off'}
							type="button"
							onclick={() => onOutlineOpenChange(!outlineOpen)}
						>
							Outline
						</Toolbar.Button>
					{/snippet}
				</Tooltip.Trigger>
				<Tooltip.Portal>
					<Tooltip.Content
						side="bottom"
						sideOffset={12}
						class="z-50 flex items-center gap-2 rounded-md border border-rule bg-paper/98 px-2.5 py-1.5 font-sans text-[0.74rem] text-ink shadow-[0_4px_12px_rgba(0,0,0,0.06)] select-none outline-none backdrop-blur-md"
					>
						<span>Manuscript outline</span>
						<kbd class="rounded border border-rule/80 bg-page px-1.5 py-0.5 font-mono text-[0.7rem] font-medium tracking-wide text-muted shadow-[0_1px_0_rgba(0,0,0,0.04)]">{formatForDisplay(APP_SHORTCUTS.outline)}</kbd>
					</Tooltip.Content>
				</Tooltip.Portal>
			</Tooltip.Root>

			<!-- 3. Notes (Toggle Button) -->
			<Tooltip.Root>
				<Tooltip.Trigger>
					{#snippet child({ props: tooltipProps })}
						<Toolbar.Button
							{...tooltipProps}
							aria-pressed={notesOpen}
							disabled={readerMode}
							class="flex h-7 min-h-7 shrink-0 cursor-pointer items-center rounded border border-transparent bg-transparent px-2 text-[0.78rem] font-medium leading-none text-muted transition-colors select-none hover:border-rule hover:bg-paper hover:text-accent-ink focus-visible:border-rule focus-visible:bg-paper focus-visible:text-accent-ink focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-1 data-[mode=on]:border-rule data-[mode=on]:bg-paper data-[mode=on]:text-accent-ink disabled:pointer-events-none disabled:opacity-40"
							data-mode={notesOpen ? 'on' : 'off'}
							type="button"
							onclick={() => onNotesOpenChange(!notesOpen)}
						>
							Notes
						</Toolbar.Button>
					{/snippet}
				</Tooltip.Trigger>
				<Tooltip.Portal>
					<Tooltip.Content
						side="bottom"
						sideOffset={12}
						class="z-50 flex items-center gap-2 rounded-md border border-rule bg-paper/98 px-2.5 py-1.5 font-sans text-[0.74rem] text-ink shadow-[0_4px_12px_rgba(0,0,0,0.06)] select-none outline-none backdrop-blur-md"
					>
						<span>Writer's notes</span>
						<kbd class="rounded border border-rule/80 bg-page px-1.5 py-0.5 font-mono text-[0.7rem] font-medium tracking-wide text-muted shadow-[0_1px_0_rgba(0,0,0,0.04)]">{formatForDisplay(APP_SHORTCUTS.addNote)}</kbd>
					</Tooltip.Content>
				</Tooltip.Portal>
			</Tooltip.Root>

			<!-- SPACER: Separates left group from right group on wide screens -->
			<span class="hidden min-[42.01rem]:block min-[42.01rem]:flex-1 min-[42.01rem]:min-w-xs" aria-hidden="true"></span>

			<!-- RIGHT CLUSTER: Focus, Hemingway, Syntax, Style, Search, Shortcuts -->

			<!-- 5. Focus (Dropdown Menu) -->
			<DropdownMenu.Root bind:open={focusMenuOpen}>
				<DropdownMenu.Trigger disabled={readerMode}>
					{#snippet child({ props: triggerProps })}
						<Toolbar.Button
							{...triggerProps}
							aria-pressed={focusMode || typewriterMode}
							disabled={readerMode}
							class="group flex h-7 min-h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded border border-transparent bg-transparent px-2 text-[0.78rem] font-medium leading-none text-muted transition-colors select-none hover:border-rule hover:bg-paper hover:text-accent-ink focus-visible:border-rule focus-visible:bg-paper focus-visible:text-accent-ink focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-1 data-[mode=on]:border-rule data-[mode=on]:bg-paper data-[mode=on]:text-accent-ink data-[state=open]:border-rule data-[state=open]:bg-paper data-[state=open]:text-accent-ink disabled:pointer-events-none disabled:opacity-40"
							data-mode={focusMode || typewriterMode ? 'on' : 'off'}
						>
							<span>Focus</span>
							<ChevronDown size={14} class="opacity-70 transition-transform duration-150 group-data-[state=open]:rotate-180" aria-hidden="true" />
						</Toolbar.Button>
					{/snippet}
				</DropdownMenu.Trigger>
				<DropdownMenu.Portal>
					<DropdownMenu.Content
						align="start"
						collisionPadding={8}
						sticky="always"
						class="z-50 min-w-54 max-w-[calc(100vw-1rem)] rounded-md border border-rule bg-paper/98 px-1 py-1.5 font-sans text-[0.82rem] text-ink shadow-[0_8px_24px_rgba(0,0,0,0.06),0_2px_6px_rgba(0,0,0,0.03)] backdrop-blur-md outline-none"
						sideOffset={12}
					>
						<DropdownMenu.RadioGroup
							value={focusMode ? focusScope : 'off'}
							onValueChange={(val) => {
								if (val === 'off') {
									onFocusModeChange(false);
								} else {
									onFocusScopeChange(val);
								}
							}}
						>
							<DropdownMenu.RadioItem
								class="flex min-h-8 cursor-pointer items-center gap-2 rounded px-1 py-1 select-none outline-none data-highlighted:bg-page data-highlighted:text-ink"
								closeOnSelect={false}
								value="off"
							>
								{#snippet children({ checked })}
									<span class="w-4 shrink-0 text-center font-bold text-ink" aria-hidden="true">
										{checked ? '✓' : ''}
									</span>
									<span>Off</span>
								{/snippet}
							</DropdownMenu.RadioItem>
							<DropdownMenu.RadioItem
								class="flex min-h-8 cursor-pointer items-center gap-2 rounded px-1 py-1 select-none outline-none data-highlighted:bg-page data-highlighted:text-ink"
								closeOnSelect={false}
								value="sentence"
							>
								{#snippet children({ checked })}
									<span class="w-4 shrink-0 text-center font-bold text-ink" aria-hidden="true">
										{checked ? '✓' : ''}
									</span>
									<span>Sentence</span>
								{/snippet}
							</DropdownMenu.RadioItem>
							<DropdownMenu.RadioItem
								class="flex min-h-8 cursor-pointer items-center gap-2 rounded px-1 py-1 select-none outline-none data-highlighted:bg-page data-highlighted:text-ink"
								closeOnSelect={false}
								value="paragraph"
							>
								{#snippet children({ checked })}
									<span class="w-4 shrink-0 text-center font-bold text-ink" aria-hidden="true">
										{checked ? '✓' : ''}
									</span>
									<span>Paragraph</span>
								{/snippet}
							</DropdownMenu.RadioItem>
						</DropdownMenu.RadioGroup>
						<DropdownMenu.Separator class="mx-1.5 my-1.5 h-px bg-rule" />
						<DropdownMenu.CheckboxItem
							checked={typewriterMode}
							class="flex min-h-8 cursor-pointer items-center gap-2 rounded px-1 py-1 select-none outline-none data-highlighted:bg-page data-highlighted:text-ink"
							closeOnSelect={false}
							onCheckedChange={onTypewriterModeChange}
						>
							{#snippet children({ checked })}
								<span class="w-4 shrink-0 text-center font-bold text-ink" aria-hidden="true">
									{checked ? '✓' : ''}
								</span>
								<span>Typewriter mode</span>
							{/snippet}
						</DropdownMenu.CheckboxItem>
					</DropdownMenu.Content>
				</DropdownMenu.Portal>
			</DropdownMenu.Root>

			<!-- 6. Hemingway (Toggle Button) -->
			<Tooltip.Root>
				<Tooltip.Trigger>
					{#snippet child({ props: tooltipProps })}
						<Toolbar.Button
							{...tooltipProps}
							aria-pressed={hemingwayMode}
							disabled={readerMode}
							class="flex h-7 min-h-7 shrink-0 cursor-pointer items-center rounded border border-transparent bg-transparent px-2 text-[0.78rem] font-medium leading-none text-muted transition-colors select-none hover:border-rule hover:bg-paper hover:text-accent-ink focus-visible:border-rule focus-visible:bg-paper focus-visible:text-accent-ink focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-1 data-[mode=on]:border-rule data-[mode=on]:bg-paper data-[mode=on]:text-accent-ink disabled:pointer-events-none disabled:opacity-40"
							data-mode={hemingwayMode ? 'on' : 'off'}
							type="button"
							onclick={() => onHemingwayModeChange(!hemingwayMode)}
						>
							Hemingway
						</Toolbar.Button>
					{/snippet}
				</Tooltip.Trigger>
				<Tooltip.Portal>
					<Tooltip.Content
						side="bottom"
						sideOffset={12}
						class="z-50 flex items-center gap-2 rounded-md border border-rule bg-paper/98 px-2.5 py-1.5 font-sans text-[0.74rem] text-ink shadow-[0_4px_12px_rgba(0,0,0,0.06)] select-none outline-none backdrop-blur-md"
					>
						<span>Hemingway mode (forward-only writing)</span>
						<kbd class="rounded border border-rule/80 bg-page px-1.5 py-0.5 font-mono text-[0.7rem] font-medium tracking-wide text-muted shadow-[0_1px_0_rgba(0,0,0,0.04)]">{formatForDisplay(APP_SHORTCUTS.hemingway)}</kbd>
					</Tooltip.Content>
				</Tooltip.Portal>
			</Tooltip.Root>

			<!-- 7. Syntax (Dropdown Menu) -->
			<div class="flex shrink-0 items-center" aria-label="Syntax controls">
				<DropdownMenu.Root bind:open={() => syntaxMenuOpen && syntaxStatus.kind !== 'failed', setSyntaxMenuOpen}>
					<DropdownMenu.Trigger disabled={readerMode && syntaxStatus.kind !== 'failed'}>
						{#snippet child({ props: triggerProps })}
							<Toolbar.Button
								{...triggerProps}
								bind:ref={syntaxButton}
								aria-label={syntaxStatus.kind === 'failed' ? 'Retry syntax' : 'Syntax'}
								aria-haspopup={syntaxStatus.kind === 'failed' ? undefined : 'menu'}
								aria-expanded={syntaxStatus.kind === 'failed' ? undefined : syntaxMenuOpen}
								title={syntaxStatus.kind === 'failed' ? syntaxStatus.message : undefined}
								aria-describedby="writer-syntax-status"
								aria-pressed={syntaxStatus.kind === 'failed' ? undefined : syntaxMode}
								disabled={readerMode && syntaxStatus.kind !== 'failed'}
								class={syntaxStatus.kind === 'failed' ? 'flex h-7 min-h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded border border-rule bg-paper px-2 text-[0.78rem] font-medium leading-none text-mark transition-colors select-none hover:border-mark/40 hover:bg-mark/5 focus-visible:outline-2 focus-visible:outline-mark focus-visible:outline-offset-1' : 'group flex h-7 min-h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded border border-transparent bg-transparent px-2 text-[0.78rem] font-medium leading-none text-muted transition-colors select-none hover:border-rule hover:bg-paper hover:text-accent-ink focus-visible:border-rule focus-visible:bg-paper focus-visible:text-accent-ink focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-1 data-[mode=on]:border-rule data-[mode=on]:bg-paper data-[mode=on]:text-accent-ink data-[state=open]:border-rule data-[state=open]:bg-paper data-[state=open]:text-accent-ink disabled:pointer-events-none disabled:opacity-40'}
								data-mode={syntaxMode ? 'on' : 'off'}
							>
								<span>Syntax</span>
								{#if syntaxStatus.kind === 'failed'}<RotateCcw size={14} aria-hidden="true" />{:else}<ChevronDown size={14} class="opacity-70 transition-transform duration-150 group-data-[state=open]:rotate-180" aria-hidden="true" />{/if}
							</Toolbar.Button>
						{/snippet}
					</DropdownMenu.Trigger>
					<DropdownMenu.Portal>
						<DropdownMenu.Content
							align="start"
							collisionPadding={8}
							sticky="always"
							class="z-50 min-w-56 max-w-[calc(100vw-1rem)] rounded-md border border-rule bg-paper/98 px-1 py-1.5 font-sans text-[0.82rem] text-ink shadow-[0_8px_24px_rgba(0,0,0,0.06),0_2px_6px_rgba(0,0,0,0.03)] backdrop-blur-md outline-none"
							sideOffset={12}
							onCloseAutoFocus={(event) => {
								if (syntaxStatus.kind === 'failed') {
									syntaxMenuOpen = false;
									event.preventDefault();
									syntaxButton?.focus({ preventScroll: true });
								}
							}}
						>
							<DropdownMenu.Item
								class="flex min-h-8 cursor-default items-center gap-2 rounded px-1 py-1 select-none outline-none data-disabled:opacity-40 data-highlighted:bg-page data-highlighted:text-ink"
								closeOnSelect={false}
								onSelect={() => void onSyntaxModeChange(!syntaxMode)}
							>
								<span class="w-4 shrink-0 text-center font-bold text-ink" aria-hidden="true">
									{syntaxMode ? '✓' : ''}
								</span>
								<span>{syntaxMode ? 'Hide syntax' : 'Show syntax'}</span>
							</DropdownMenu.Item>
							<DropdownMenu.Separator class="mx-1.5 my-1.5 h-px bg-rule" />
							<DropdownMenu.Group>
								{#each syntaxOptions as option (option.part)}
									<DropdownMenu.CheckboxItem
										checked={syntaxParts[option.part]}
										class="flex min-h-8 cursor-default items-center gap-2 rounded px-1 py-1 select-none outline-none data-disabled:opacity-40 data-highlighted:bg-page data-highlighted:text-ink"
										closeOnSelect={false}
										disabled={!syntaxMode}
										onCheckedChange={(checked) => onSyntaxPartChange(option.part, checked)}
									>
										{#snippet children({ checked })}
											<span class="w-4 shrink-0 text-center font-bold text-ink" aria-hidden="true">
												{checked ? '✓' : ''}
											</span>
											<span class={option.className}>{option.label}</span>
										{/snippet}
									</DropdownMenu.CheckboxItem>
								{/each}
							</DropdownMenu.Group>
						</DropdownMenu.Content>
					</DropdownMenu.Portal>
				</DropdownMenu.Root>
			<span id="writer-syntax-status" aria-label="Syntax status" aria-live={syntaxStatus.kind === 'failed' ? 'polite' : 'off'} class="sr-only" title={syntaxStatus.kind === 'failed' ? syntaxStatus.message : undefined}>
				{#if syntaxStatus.kind !== 'off'}<span>{'Syntax: '}</span>{syntaxStatus.kind}{/if}
				{#if syntaxStatus.kind === 'failed'}<span>. {syntaxStatus.message}</span>{/if}
			</span>
			</div>

			<!-- 8. Style (Dropdown Menu, formerly Review) -->
			<div class="flex shrink-0 items-center" aria-label="Style controls">
				<DropdownMenu.Root bind:open={() => styleMenuOpen && styleStatus.kind !== 'failed', setStyleMenuOpen}>
					<DropdownMenu.Trigger disabled={readerMode && styleStatus.kind !== 'failed'}>
						{#snippet child({ props: triggerProps })}
							<Toolbar.Button
								{...triggerProps}
								bind:ref={styleButton}
								aria-label={styleStatus.kind === 'failed' ? 'Retry style' : 'Style'}
								aria-haspopup={styleStatus.kind === 'failed' ? undefined : 'menu'}
								aria-expanded={styleStatus.kind === 'failed' ? undefined : styleMenuOpen}
								title={styleStatus.kind === 'failed' ? styleStatus.message : undefined}
								aria-describedby="writer-style-status"
								aria-pressed={styleStatus.kind === 'failed' ? undefined : reviewMode}
								disabled={readerMode && styleStatus.kind !== 'failed'}
								class={styleStatus.kind === 'failed' ? 'flex h-7 min-h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded border border-rule bg-paper px-2 text-[0.78rem] font-medium leading-none text-mark transition-colors select-none hover:border-mark/40 hover:bg-mark/5 focus-visible:outline-2 focus-visible:outline-mark focus-visible:outline-offset-1' : 'group flex h-7 min-h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded border border-transparent bg-transparent px-2 text-[0.78rem] font-medium leading-none text-muted transition-colors select-none hover:border-rule hover:bg-paper hover:text-accent-ink focus-visible:border-rule focus-visible:bg-paper focus-visible:text-accent-ink focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-1 data-[mode=on]:border-rule data-[mode=on]:bg-paper data-[mode=on]:text-accent-ink data-[state=open]:border-rule data-[state=open]:bg-paper data-[state=open]:text-accent-ink disabled:pointer-events-none disabled:opacity-40'}
								data-mode={reviewMode ? 'on' : 'off'}
							>
								<span>Style</span>
								{#if styleStatus.kind === 'failed'}<RotateCcw size={14} aria-hidden="true" />{:else}<ChevronDown size={14} class="opacity-70 transition-transform duration-150 group-data-[state=open]:rotate-180" aria-hidden="true" />{/if}
							</Toolbar.Button>
						{/snippet}
					</DropdownMenu.Trigger>
					<DropdownMenu.Portal>
						<DropdownMenu.Content
							align="start"
							collisionPadding={8}
							sticky="always"
							class="z-50 min-w-56 max-w-[calc(100vw-1rem)] rounded-md border border-rule bg-paper/98 px-1 py-1.5 font-sans text-[0.82rem] text-ink shadow-[0_8px_24px_rgba(0,0,0,0.06),0_2px_6px_rgba(0,0,0,0.03)] backdrop-blur-md outline-none"
							sideOffset={12}
							onCloseAutoFocus={(event) => {
								if (styleStatus.kind === 'failed') {
									styleMenuOpen = false;
									event.preventDefault();
									styleButton?.focus({ preventScroll: true });
								}
							}}
						>
							<DropdownMenu.Item
								class="flex min-h-8 cursor-default items-center gap-2 rounded px-1 py-1 select-none outline-none data-disabled:opacity-40 data-highlighted:bg-page data-highlighted:text-ink"
								closeOnSelect={false}
								onSelect={() => void onReviewModeChange(!reviewMode)}
							>
								<span class="w-4 shrink-0 text-center font-bold text-ink" aria-hidden="true">
									{reviewMode ? '✓' : ''}
								</span>
								<span>{reviewMode ? 'Disable style checks' : 'Enable style checks'}</span>
							</DropdownMenu.Item>
							<DropdownMenu.Separator class="mx-1.5 my-1.5 h-px bg-rule" />
							<DropdownMenu.Group>
								{#each reviewOptions as option (option.check)}
									<DropdownMenu.CheckboxItem
										checked={reviewChecks[option.check]}
										class="flex min-h-8 cursor-default items-center gap-2 rounded px-1 py-1 select-none outline-none data-disabled:opacity-40 data-highlighted:bg-page data-highlighted:text-ink"
										closeOnSelect={false}
										disabled={!reviewMode}
										onCheckedChange={(checked) =>
											void onReviewCheckChange(option.check, checked)}
									>
										{#snippet children({ checked })}
											<span class="w-4 shrink-0 text-center font-bold text-ink" aria-hidden="true">
												{checked ? '✓' : ''}
											</span>
											<span>{option.label}</span>
										{/snippet}
									</DropdownMenu.CheckboxItem>
								{/each}
							</DropdownMenu.Group>
						</DropdownMenu.Content>
					</DropdownMenu.Portal>
				</DropdownMenu.Root>
			<span id="writer-style-status" aria-label="Style status" aria-live={styleStatus.kind === 'failed' ? 'polite' : 'off'} class="sr-only" title={styleStatus.kind === 'failed' ? styleStatus.message : undefined}>
				{#if styleStatus.kind !== 'off'}<span>{'Style: '}</span>{styleStatus.kind}{/if}
				{#if styleStatus.kind === 'failed'}<span>. {styleStatus.message}</span>{/if}
			</span>
			</div>

			<!-- 9. Search (Toggle Action Button) -->
			<Tooltip.Root>
				<Tooltip.Trigger>
					{#snippet child({ props: tooltipProps })}
						<Toolbar.Button
							{...tooltipProps}
							aria-pressed={searchOpen}
							disabled={readerMode}
							class="flex h-7 min-h-7 shrink-0 cursor-pointer items-center rounded border border-transparent bg-transparent px-2 text-[0.78rem] font-medium leading-none text-muted transition-colors select-none hover:border-rule hover:bg-paper hover:text-accent-ink focus-visible:border-rule focus-visible:bg-paper focus-visible:text-accent-ink focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-1 data-[mode=on]:border-rule data-[mode=on]:bg-paper data-[mode=on]:text-accent-ink disabled:pointer-events-none disabled:opacity-40"
							data-mode={searchOpen ? 'on' : 'off'}
							type="button"
							onclick={onSearch}
						>
							Search
						</Toolbar.Button>
					{/snippet}
				</Tooltip.Trigger>
				<Tooltip.Portal>
					<Tooltip.Content
						side="bottom"
						sideOffset={12}
						class="z-50 flex items-center gap-2 rounded-md border border-rule bg-paper/98 px-2.5 py-1.5 font-sans text-[0.74rem] text-ink shadow-[0_4px_12px_rgba(0,0,0,0.06)] select-none outline-none backdrop-blur-md"
					>
						<span>Find in manuscript</span>
						<kbd class="rounded border border-rule/80 bg-page px-1.5 py-0.5 font-mono text-[0.7rem] font-medium tracking-wide text-muted shadow-[0_1px_0_rgba(0,0,0,0.04)]">{formatForDisplay('Mod+F')}</kbd>
					</Tooltip.Content>
				</Tooltip.Portal>
			</Tooltip.Root>

			<!-- 10. Shortcuts (Dialog Trigger) -->
			<Tooltip.Root>
				<Tooltip.Trigger>
					{#snippet child({ props: tooltipProps })}
						<Toolbar.Button
							{...tooltipProps}
							class="flex h-7 min-h-7 shrink-0 cursor-pointer items-center rounded border border-transparent bg-transparent px-2 text-[0.78rem] font-medium leading-none text-muted transition-colors select-none hover:border-rule hover:bg-paper hover:text-accent-ink focus-visible:border-rule focus-visible:bg-paper focus-visible:text-accent-ink focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-1"
							type="button"
							onclick={onGuideOpen}
						>
							Shortcuts
						</Toolbar.Button>
					{/snippet}
				</Tooltip.Trigger>
				<Tooltip.Portal>
					<Tooltip.Content
						side="bottom"
						sideOffset={12}
						class="z-50 flex items-center gap-2 rounded-md border border-rule bg-paper/98 px-2.5 py-1.5 font-sans text-[0.74rem] text-ink shadow-[0_4px_12px_rgba(0,0,0,0.06)] select-none outline-none backdrop-blur-md"
					>
						<span>Keyboard shortcuts</span>
						<kbd class="rounded border border-rule/80 bg-page px-1.5 py-0.5 font-mono text-[0.7rem] font-medium tracking-wide text-muted shadow-[0_1px_0_rgba(0,0,0,0.04)]">{formatForDisplay(APP_SHORTCUTS.guide)}</kbd>
					</Tooltip.Content>
				</Tooltip.Portal>
			</Tooltip.Root>
		</Toolbar.Root>
	</Tooltip.Provider>
</header>

