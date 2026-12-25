<script lang="ts">
	import { getFormatForDisplay } from '@tanstack/svelte-hotkeys';
	import { DropdownMenu, Toolbar, Tooltip } from 'bits-ui';
	import { APP_SHORTCUTS, fileActionNames } from './writer-commands';
	import WriterButton from './WriterButton.svelte';
	import WriterMenuTrigger from './WriterMenuTrigger.svelte';
	import WriterMenuContent from './WriterMenuContent.svelte';
	import WriterMenuItem from './WriterMenuItem.svelte';
	import WriterSeparator from './WriterSeparator.svelte';
	import WriterTooltipContent from './WriterTooltipContent.svelte';
	import type { ClipboardStatusView } from './writer-clipboard';
	import type { FocusScope, PartOfSpeech, ReviewCheck, ToolStatus } from './writer-types';
	import { sentence } from './writer-workspace-presenters';
	const formatForDisplay = getFormatForDisplay();
	const TOOLS = {
		syntax: { name: 'Syntax highlighting', ready: 'Syntax highlighting is ready.' },
		style: { name: 'Style checks', ready: 'Style checks are ready.' }
	} as const;
	function toolStatusText(tool: keyof typeof TOOLS, status: ToolStatus): string {
		switch (status.kind) {
			case 'off':
				return '';
			case 'loading':
				return `Loading ${TOOLS[tool].name.toLowerCase()}…`;
			case 'ready':
				return TOOLS[tool].ready;
			case 'failed':
				return `${TOOLS[tool].name} failed. ${sentence(status.message)}`;
		}
	}

	interface Props {
		readonly actionBarOpen: boolean;
		readonly actionStatus: string;
		readonly clipboard: ClipboardStatusView;
		readonly syntaxStatus: ToolStatus;
		readonly styleStatus: ToolStatus;
		readonly onRetrySyntax: () => void;
		readonly onRetryStyle: () => void;
		readonly canJumpToEnd?: boolean;
		readonly canJumpToTop?: boolean;
		readonly canRedo?: boolean;
		readonly canSelectAll?: boolean;
		readonly canUndo?: boolean;
		readonly focusScope: FocusScope;
		readonly hasSelection?: boolean;
		readonly hemingwayMode: boolean;
		readonly notesOpen: boolean;
		readonly onActionBarToggle: () => void;
		readonly onClearFormatting: () => void;
		readonly onCopy: () => void;
		readonly onCut: () => void;
		readonly onDelete: () => void;
		readonly onFocusScopeChange: (scope: FocusScope) => void;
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
		readonly pickerAvailable: boolean;
		readonly readerMode: boolean;
		readonly reviewChecks: Readonly<Record<ReviewCheck, boolean>>;
		readonly reviewMode: boolean;
		readonly searchOpen?: boolean;
		readonly syntaxMode: boolean;
		readonly syntaxParts: Readonly<Record<PartOfSpeech, boolean>>;
		readonly typewriterMode: boolean;
	}

	const FOCUS_OPTIONS = [
		{ scope: 'all', label: 'Off' },
		{ scope: 'sentence', label: 'Sentence' },
		{ scope: 'paragraph', label: 'Paragraph' }
	] as const satisfies readonly { scope: FocusScope; label: string }[];
	const SYNTAX_OPTIONS = [
		{ part: 'Adjective', label: 'Adjectives', className: 'text-syntax-adjective' },
		{ part: 'Noun', label: 'Nouns', className: 'text-syntax-noun' },
		{ part: 'Adverb', label: 'Adverbs', className: 'text-syntax-adverb' },
		{ part: 'Verb', label: 'Verbs', className: 'text-syntax-verb' },
		{ part: 'Conjunction', label: 'Conjunctions', className: 'text-syntax-conjunction' }
	] as const satisfies readonly { part: PartOfSpeech; label: string; className: string }[];
	const REVIEW_OPTIONS = [
		{ check: 'weasel', label: 'Weasel words' },
		{ check: 'illusion', label: 'Repeated words' },
		{ check: 'so', label: 'Starts with “so”' },
		{ check: 'thereIs', label: '“There is” or “there are”' },
		{ check: 'passive', label: 'Passive voice' },
		{ check: 'adverb', label: 'Weak adverbs' },
		{ check: 'tooWordy', label: 'Wordy phrases' },
		{ check: 'cliches', label: 'Clichés' },
		{ check: 'eprime', label: 'E-Prime, forms of “to be”' }
	] as const satisfies readonly { check: ReviewCheck; label: string }[];

	const {
		actionBarOpen,
		actionStatus,
		clipboard,
		syntaxStatus,
		styleStatus,
		onRetrySyntax,
		onRetryStyle,
		canJumpToEnd = false,
		canJumpToTop = false,
		canRedo = false,
		canSelectAll = false,
		canUndo = false,
		focusScope,
		hasSelection = false,
		hemingwayMode,
		notesOpen,
		onActionBarToggle,
		onClearFormatting,
		onCopy,
		onCut,
		onDelete,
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
		pickerAvailable,
		readerMode,
		reviewChecks,
		reviewMode,
		searchOpen = false,
		syntaxMode,
		syntaxParts,
		typewriterMode
	}: Props = $props();
	const fileActions = $derived(fileActionNames(pickerAvailable));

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

	const feedbackIssue = $derived(
		syntaxStatus.kind === 'failed' || styleStatus.kind === 'failed' || clipboard.needsAttention
	);
</script>

<header
	class="flex items-center justify-between border-b border-rule bg-page py-3xs pr-[max(var(--spacing-bar-inset),env(safe-area-inset-right))] pl-[max(var(--spacing-bar-inset),env(safe-area-inset-left))] font-sans text-muted transition-opacity group-data-[focused=true]:opacity-35 group-data-[focused=true]:focus-within:opacity-100 group-data-[focused=true]:hover:opacity-100"
	aria-label="Writing controls"
	style:opacity={feedbackIssue ? 1 : undefined}
	style:transition={feedbackIssue ? 'none' : undefined}
>
	<!-- Menu focus scopes can restore a tooltip trigger during setup; the menu owns hints until closed. -->
	<Tooltip.Provider
		delayDuration={400}
		skipDelayDuration={200}
		disabled={
			fileMenuOpen ||
			editMenuOpen ||
			viewMenuOpen ||
			focusMenuOpen ||
			syntaxMenuOpen ||
			styleMenuOpen
		}
	>
		<!-- Keep keyboard focus rings inside the scroller without changing the toolbar bounds. -->
		<Toolbar.Root
			class="fade-inline -m-3xs flex w-[calc(100%+2*var(--spacing-3xs))] scrollbar-none flex-nowrap items-center gap-3xs overflow-x-auto overscroll-x-contain p-3xs [&::-webkit-scrollbar]:hidden"
			loop={false}
		>
			<!-- LEFT CLUSTER: File, Edit, View, Outline, Notes -->

			<!-- 1. File (Dropdown Menu containing New, Open, Save, Save as) -->
			<DropdownMenu.Root bind:open={fileMenuOpen}>
				<DropdownMenu.Trigger>
					{#snippet child({ props: triggerProps })}
						<WriterMenuTrigger
							{...triggerProps}
							aria-label="File"
							aria-describedby="writer-file-status"
							type="button"
						>
							<span>File</span>
						</WriterMenuTrigger>
					{/snippet}
				</DropdownMenu.Trigger>
				<DropdownMenu.Portal>
					<WriterMenuContent sticky="always">
						{#if actionStatus}
							<p class="max-w-64 px-2 py-1 text-step--1 leading-relaxed text-muted">
								{actionStatus}
							</p>
							<WriterSeparator kind="menu" />
						{/if}
						<WriterMenuItem onSelect={onNew} kbd={formatForDisplay(APP_SHORTCUTS.newManuscript)}>
							New manuscript
						</WriterMenuItem>
						<WriterMenuItem
							onSelect={() => void onOpen()}
							kbd={formatForDisplay(APP_SHORTCUTS.open)}
						>
							{fileActions.open}
						</WriterMenuItem>
						<WriterMenuItem
							onSelect={() => void onSave()}
							kbd={formatForDisplay(APP_SHORTCUTS.save)}
						>
							{fileActions.save}
						</WriterMenuItem>
						{#if fileActions.saveAs}
							<WriterMenuItem
								onSelect={() => void onSaveAs()}
								kbd={formatForDisplay(APP_SHORTCUTS.saveAs)}
							>
								{fileActions.saveAs}
							</WriterMenuItem>
						{/if}
					</WriterMenuContent>
				</DropdownMenu.Portal>
			</DropdownMenu.Root>

			<!-- 2. Edit -->
			<div class="flex shrink-0 items-center gap-1.5">
				<DropdownMenu.Root bind:open={editMenuOpen}>
					<DropdownMenu.Trigger disabled={readerMode}>
						{#snippet child({ props: triggerProps })}
							<WriterMenuTrigger
								{...triggerProps}
								disabled={readerMode}
								aria-label="Edit"
								aria-describedby="writer-edit-status"
								type="button"
							>
								<span>Edit</span>
								<span
									id="writer-edit-status"
									data-testid="clipboard-status"
									aria-live="polite"
									class="sr-only"
								>
									{clipboard.message}
								</span>
							</WriterMenuTrigger>
						{/snippet}
					</DropdownMenu.Trigger>
					<DropdownMenu.Portal>
						<WriterMenuContent sticky="always">
							{#if clipboard.message}
								<p class="max-w-64 px-2 py-1 text-step--1 leading-relaxed text-muted">
									{clipboard.message}
								</p>
								<WriterSeparator kind="menu" />
							{/if}
							<WriterMenuItem disabled={!canUndo} onSelect={onUndo} kbd={formatForDisplay('Mod+Z')}>
								Undo
							</WriterMenuItem>
							<WriterMenuItem
								disabled={!canRedo}
								onSelect={onRedo}
								kbd={formatForDisplay('Mod+Shift+Z')}
							>
								Redo
							</WriterMenuItem>
							<WriterSeparator kind="menu" />
							<WriterMenuItem
								disabled={!hasSelection}
								onSelect={onCut}
								kbd={formatForDisplay('Mod+X')}
							>
								Cut
							</WriterMenuItem>
							<WriterMenuItem
								disabled={!hasSelection}
								onSelect={onCopy}
								kbd={formatForDisplay('Mod+C')}
							>
								Copy
							</WriterMenuItem>
							<WriterMenuItem onSelect={onPaste} kbd={formatForDisplay('Mod+V')}>
								Paste
							</WriterMenuItem>
							<WriterMenuItem
								disabled={!hasSelection}
								onSelect={onDelete}
								kbd={formatForDisplay('Delete')}
							>
								Delete
							</WriterMenuItem>
							<WriterMenuItem disabled={!hasSelection} onSelect={onClearFormatting}>
								Clear formatting
							</WriterMenuItem>
							<WriterSeparator kind="menu" />
							<WriterMenuItem
								disabled={!canJumpToTop}
								onSelect={onJumpToTop}
								kbd={formatForDisplay('Mod+Home')}
							>
								Jump to beginning
							</WriterMenuItem>
							<WriterMenuItem
								disabled={!canJumpToEnd}
								onSelect={onJumpToEnd}
								kbd={formatForDisplay('Mod+End')}
							>
								Jump to end
							</WriterMenuItem>
							<WriterMenuItem
								disabled={!canSelectAll}
								onSelect={onSelectAll}
								kbd={formatForDisplay('Mod+A')}
							>
								Select all
							</WriterMenuItem>
						</WriterMenuContent>
					</DropdownMenu.Portal>
				</DropdownMenu.Root>
				{#if clipboard.label}
					<span
						class="shrink-0 text-step--1 leading-none text-muted"
						title={clipboard.message}
						aria-hidden="true"
					>
						{clipboard.label}
					</span>
				{/if}
			</div>

			<!-- 3. View (Dropdown Menu containing Zoom and Action bar toggle) -->
			<DropdownMenu.Root bind:open={viewMenuOpen}>
				<DropdownMenu.Trigger>
					{#snippet child({ props: triggerProps })}
						<WriterMenuTrigger {...triggerProps} type="button">
							<span>View</span>
						</WriterMenuTrigger>
					{/snippet}
				</DropdownMenu.Trigger>
				<DropdownMenu.Portal>
					<WriterMenuContent sticky="always">
						<WriterMenuItem onSelect={onZoomIn} kbd={formatForDisplay(APP_SHORTCUTS.zoomIn)}>
							Zoom in
						</WriterMenuItem>
						<WriterMenuItem onSelect={onZoomOut} kbd={formatForDisplay(APP_SHORTCUTS.zoomOut)}>
							Zoom out
						</WriterMenuItem>
						<WriterMenuItem onSelect={onZoomReset} kbd={formatForDisplay(APP_SHORTCUTS.zoomReset)}>
							Restore default zoom
						</WriterMenuItem>
						<WriterSeparator kind="menu" />
						<WriterMenuItem
							kind="checkbox"
							checked={readerMode}
							closeOnSelect={false}
							onCheckedChange={onReaderModeToggle}
							kbd={formatForDisplay(APP_SHORTCUTS.preview)}
						>
							Reader mode
						</WriterMenuItem>
						<WriterMenuItem
							kind="checkbox"
							checked={actionBarOpen}
							closeOnSelect={false}
							onCheckedChange={onActionBarToggle}
						>
							Action bar
						</WriterMenuItem>
					</WriterMenuContent>
				</DropdownMenu.Portal>
			</DropdownMenu.Root>

			<!-- 2. Outline (Toggle Button) -->
			<Tooltip.Root>
				<Tooltip.Trigger>
					{#snippet child({ props: tooltipProps })}
						<WriterButton
							toolbar
							variant="quiet"
							{...tooltipProps}
							aria-pressed={outlineOpen}
							active={outlineOpen}
							type="button"
							onclick={() => onOutlineOpenChange(!outlineOpen)}
						>
							Outline
						</WriterButton>
					{/snippet}
				</Tooltip.Trigger>
				<Tooltip.Portal>
					<WriterTooltipContent
						side="bottom"
						label="Manuscript outline"
						kbd={formatForDisplay(APP_SHORTCUTS.outline)}
					/>
				</Tooltip.Portal>
			</Tooltip.Root>

			<!-- 3. Notes (Toggle Button) -->
			<Tooltip.Root>
				<Tooltip.Trigger>
					{#snippet child({ props: tooltipProps })}
						<WriterButton
							toolbar
							variant="quiet"
							{...tooltipProps}
							aria-pressed={notesOpen}
							disabled={readerMode}
							active={notesOpen}
							type="button"
							onclick={() => onNotesOpenChange(!notesOpen)}
						>
							Notes
						</WriterButton>
					{/snippet}
				</Tooltip.Trigger>
				<Tooltip.Portal>
					<WriterTooltipContent
						side="bottom"
						label="Manuscript notes and annotations"
						kbd={formatForDisplay(APP_SHORTCUTS.notes)}
					/>
				</Tooltip.Portal>
			</Tooltip.Root>

			<!-- SPACER: Separates the left group from the right group at every width -->
			<span class="min-w-(--spacing-xs) flex-1" aria-hidden="true"></span>

			<!-- RIGHT CLUSTER: Focus, Hemingway, Syntax, Style, Search, Shortcuts -->

			<!-- 5. Focus (Dropdown Menu) -->
			<DropdownMenu.Root bind:open={focusMenuOpen}>
				<DropdownMenu.Trigger disabled={readerMode}>
					{#snippet child({ props: triggerProps })}
						<WriterMenuTrigger
							{...triggerProps}
							aria-pressed={focusScope !== 'all' || typewriterMode}
							disabled={readerMode}
							active={focusScope !== 'all' || typewriterMode}
						>
							<span>Focus</span>
						</WriterMenuTrigger>
					{/snippet}
				</DropdownMenu.Trigger>
				<DropdownMenu.Portal>
					<WriterMenuContent sticky="always">
						<DropdownMenu.RadioGroup
							value={focusScope}
							onValueChange={(value) => {
								const option = FOCUS_OPTIONS.find(({ scope }) => scope === value);
								if (option) {
									onFocusScopeChange(option.scope);
								}
							}}
						>
							{#each FOCUS_OPTIONS as { scope, label } (scope)}
								<WriterMenuItem kind="radio" closeOnSelect={false} value={scope}>
									{label}
								</WriterMenuItem>
							{/each}
						</DropdownMenu.RadioGroup>
						<WriterSeparator kind="menu" />
						<WriterMenuItem
							kind="checkbox"
							checked={typewriterMode}
							closeOnSelect={false}
							onCheckedChange={onTypewriterModeChange}
						>
							Typewriter mode
						</WriterMenuItem>
					</WriterMenuContent>
				</DropdownMenu.Portal>
			</DropdownMenu.Root>

			<!-- 6. Hemingway (Toggle Button) -->
			<Tooltip.Root>
				<Tooltip.Trigger>
					{#snippet child({ props: tooltipProps })}
						<WriterButton
							toolbar
							variant="quiet"
							{...tooltipProps}
							aria-pressed={hemingwayMode}
							disabled={readerMode}
							active={hemingwayMode}
							type="button"
							onclick={() => onHemingwayModeChange(!hemingwayMode)}
						>
							Hemingway
						</WriterButton>
					{/snippet}
				</Tooltip.Trigger>
				<Tooltip.Portal>
					<WriterTooltipContent
						side="bottom"
						label="Hemingway mode, forward-only writing"
						kbd={formatForDisplay(APP_SHORTCUTS.hemingway)}
					/>
				</Tooltip.Portal>
			</Tooltip.Root>

			<!-- 7. Syntax (Dropdown Menu) -->
			<div class="flex shrink-0 items-center" role="group" aria-label="Syntax controls">
				<DropdownMenu.Root
					bind:open={() => syntaxMenuOpen && syntaxStatus.kind !== 'failed', setSyntaxMenuOpen}
				>
					<DropdownMenu.Trigger disabled={readerMode && syntaxStatus.kind !== 'failed'}>
						{#snippet child({ props: triggerProps })}
							<WriterMenuTrigger
								{...triggerProps}
								bind:ref={syntaxButton}
								aria-label={syntaxStatus.kind === 'failed' ? 'Retry syntax' : 'Syntax'}
								aria-haspopup={syntaxStatus.kind === 'failed' ? undefined : 'menu'}
								aria-expanded={syntaxStatus.kind === 'failed' ? undefined : syntaxMenuOpen}
								title={
									syntaxStatus.kind === 'failed'
										? `${toolStatusText('syntax', syntaxStatus)} Select to try again.`
										: undefined
								}
								aria-describedby="writer-syntax-status"
								aria-pressed={syntaxStatus.kind === 'failed' ? undefined : syntaxMode}
								disabled={readerMode && syntaxStatus.kind !== 'failed'}
								failed={syntaxStatus.kind === 'failed'}
								active={syntaxMode}
							>
								<span>Syntax</span>
							</WriterMenuTrigger>
						{/snippet}
					</DropdownMenu.Trigger>
					<DropdownMenu.Portal>
						<WriterMenuContent
							sticky="always"
							onCloseAutoFocus={(event) => {
								if (syntaxStatus.kind === 'failed') {
									syntaxMenuOpen = false;
									event.preventDefault();
									syntaxButton?.focus({ preventScroll: true });
								}
							}}
						>
							<WriterMenuItem
								kind="checkbox"
								checked={syntaxMode}
								closeOnSelect={false}
								onCheckedChange={(checked) => void onSyntaxModeChange(checked)}
							>
								Show syntax
							</WriterMenuItem>
							<WriterSeparator kind="menu" />
							<DropdownMenu.Group>
								{#each SYNTAX_OPTIONS as option (option.part)}
									<WriterMenuItem
										kind="checkbox"
										checked={syntaxParts[option.part]}
										closeOnSelect={false}
										disabled={!syntaxMode}
										onCheckedChange={(checked) => onSyntaxPartChange(option.part, checked)}
									>
										<span class={option.className}>{option.label}</span>
									</WriterMenuItem>
								{/each}
							</DropdownMenu.Group>
						</WriterMenuContent>
					</DropdownMenu.Portal>
				</DropdownMenu.Root>
				<span
					id="writer-syntax-status"
					data-testid="syntax-status"
					aria-live={syntaxStatus.kind === 'failed' ? 'polite' : 'off'}
					class="sr-only"
				>
					{toolStatusText('syntax', syntaxStatus)}
				</span>
			</div>

			<!-- 8. Style (Dropdown Menu, formerly Review) -->
			<div class="flex shrink-0 items-center" role="group" aria-label="Style controls">
				<DropdownMenu.Root
					bind:open={() => styleMenuOpen && styleStatus.kind !== 'failed', setStyleMenuOpen}
				>
					<DropdownMenu.Trigger disabled={readerMode && styleStatus.kind !== 'failed'}>
						{#snippet child({ props: triggerProps })}
							<WriterMenuTrigger
								{...triggerProps}
								bind:ref={styleButton}
								aria-label={styleStatus.kind === 'failed' ? 'Retry style' : 'Style'}
								aria-haspopup={styleStatus.kind === 'failed' ? undefined : 'menu'}
								aria-expanded={styleStatus.kind === 'failed' ? undefined : styleMenuOpen}
								title={
									styleStatus.kind === 'failed'
										? `${toolStatusText('style', styleStatus)} Select to try again.`
										: undefined
								}
								aria-describedby="writer-style-status"
								aria-pressed={styleStatus.kind === 'failed' ? undefined : reviewMode}
								disabled={readerMode && styleStatus.kind !== 'failed'}
								failed={styleStatus.kind === 'failed'}
								active={reviewMode}
							>
								<span>Style</span>
							</WriterMenuTrigger>
						{/snippet}
					</DropdownMenu.Trigger>
					<DropdownMenu.Portal>
						<WriterMenuContent
							sticky="always"
							onCloseAutoFocus={(event) => {
								if (styleStatus.kind === 'failed') {
									styleMenuOpen = false;
									event.preventDefault();
									styleButton?.focus({ preventScroll: true });
								}
							}}
						>
							<WriterMenuItem
								kind="checkbox"
								checked={reviewMode}
								closeOnSelect={false}
								onCheckedChange={(checked) => void onReviewModeChange(checked)}
							>
								Show style checks
							</WriterMenuItem>
							<WriterSeparator kind="menu" />
							<DropdownMenu.Group>
								{#each REVIEW_OPTIONS as option (option.check)}
									<WriterMenuItem
										kind="checkbox"
										checked={reviewChecks[option.check]}
										closeOnSelect={false}
										disabled={!reviewMode}
										onCheckedChange={(checked) => void onReviewCheckChange(option.check, checked)}
									>
										{option.label}
									</WriterMenuItem>
								{/each}
							</DropdownMenu.Group>
						</WriterMenuContent>
					</DropdownMenu.Portal>
				</DropdownMenu.Root>
				<span
					id="writer-style-status"
					data-testid="style-status"
					aria-live={styleStatus.kind === 'failed' ? 'polite' : 'off'}
					class="sr-only"
				>
					{toolStatusText('style', styleStatus)}
				</span>
			</div>

			<!-- 9. Find (Toggle Action Button) -->
			<Tooltip.Root>
				<Tooltip.Trigger>
					{#snippet child({ props: tooltipProps })}
						<WriterButton
							toolbar
							variant="quiet"
							{...tooltipProps}
							aria-pressed={searchOpen}
							disabled={readerMode}
							active={searchOpen}
							type="button"
							onclick={onSearch}
						>
							Find
						</WriterButton>
					{/snippet}
				</Tooltip.Trigger>
				<Tooltip.Portal>
					<WriterTooltipContent
						side="bottom"
						label="Find in manuscript"
						kbd={formatForDisplay('Mod+F')}
					/>
				</Tooltip.Portal>
			</Tooltip.Root>

			<!-- 10. Shortcuts (Dialog Trigger) -->
			<Tooltip.Root>
				<Tooltip.Trigger>
					{#snippet child({ props: tooltipProps })}
						<WriterButton
							toolbar
							variant="quiet"
							{...tooltipProps}
							type="button"
							onclick={onGuideOpen}
						>
							Shortcuts
						</WriterButton>
					{/snippet}
				</Tooltip.Trigger>
				<Tooltip.Portal>
					<WriterTooltipContent
						side="bottom"
						label="Keyboard shortcuts"
						kbd={formatForDisplay(APP_SHORTCUTS.guide)}
					/>
				</Tooltip.Portal>
			</Tooltip.Root>
		</Toolbar.Root>
	</Tooltip.Provider>
</header>
