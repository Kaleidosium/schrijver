<script lang="ts">
	import WriterButton from './WriterButton.svelte';
	import WriterDialog from './WriterDialog.svelte';
	import type { OutlineItem } from '#lib/writer-document.js';
	import { Check, NotebookPen } from '@lucide/svelte';
	import { getFormatForDisplay, type HotkeyChord } from '@tanstack/svelte-hotkeys';
	import { commandHelp } from './writer-commands';
	import type { NoteView } from './writer-types';
	import { focusRing } from './writer-styles';
	import WriterIcon from './WriterIcon.svelte';
	import WriterKbd from './WriterKbd.svelte';
	import WriterNoteEditor from './WriterNoteEditor.svelte';
	import WriterSectionLabel from './WriterSectionLabel.svelte';
	const formatForDisplay = getFormatForDisplay();

	interface Props {
		readonly activeNoteId?: string | undefined;
		readonly autofocusNoteId?: string | undefined;
		readonly editingSessionId: string | undefined;
		readonly guideOpen: boolean;
		readonly noteShift?: number;
		readonly noteViews: readonly NoteView[];
		readonly notesOpen: boolean;
		readonly onActivateNote: (id: string) => void;
		readonly onAddNote?: (() => void) | undefined;
		readonly onAutofocusNote: (id: string) => void;
		readonly onCloseGuide: () => void;
		readonly onDeleteNote: (id: string) => void;
		readonly onEscapeNote?: (() => void) | undefined;
		readonly onJumpToNote: (id: string) => void;
		readonly onJumpToHeading: (item: OutlineItem) => void;
		readonly onReattachNote: (id: string) => void;
		readonly onResolveNote: (id: string, resolved: boolean) => void;
		readonly onUpdateNote: (id: string, body: string) => void;
		readonly outline: readonly OutlineItem[];
		readonly outlineOpen: boolean;
		readonly pickerAvailable: boolean;
		readonly searchOpen?: boolean;
	}

	const {
		activeNoteId,
		autofocusNoteId,
		editingSessionId,
		guideOpen,
		noteShift = 0,
		noteViews,
		notesOpen,
		onActivateNote,
		onAddNote,
		onAutofocusNote,
		onCloseGuide,
		onDeleteNote,
		onEscapeNote,
		onJumpToNote,
		onJumpToHeading,
		onReattachNote,
		onResolveNote,
		onUpdateNote,
		outline,
		outlineOpen,
		pickerAvailable,
		searchOpen = false
	}: Props = $props();
	const help = $derived(commandHelp(pickerAvailable));
	const guideScopes = ['Application', 'Editor'] as const;

	function parseShortcutKeys(shortcut: HotkeyChord): string[] {
		return formatForDisplay(shortcut, { separatorToken: '|' }).split('|');
	}

	// One state per card: a lost passage outranks the active highlight.
	function noteState(view: NoteView): 'orphaned' | 'active' | undefined {
		if (view.orphaned) {
			return 'orphaned';
		}
		return activeNoteId === view.note.id ? 'active' : undefined;
	}

	// The visible text comes first. An orphaned card adds the passage it lost.
	function jumpName(view: NoteView): string {
		if (!view.orphaned) {
			return `${view.label}: jump to annotation`;
		}
		return view.passage === view.label ? view.label : `${view.label}: ${view.passage}`;
	}

	function controlName(verb: string, view: NoteView): string {
		return view.note.kind === 'annotation'
			? `${verb} annotation: ${view.passage}`
			: `${verb} manuscript note`;
	}
</script>

{#if outlineOpen}
	<aside
		class={[
			'absolute bottom-0 left-0 z-12 print:hidden w-[calc(100vw-1rem)] max-w-80 overflow-auto overscroll-contain border-r border-rule bg-page-translucent p-s font-sans text-step-0 text-muted shadow-overlay backdrop-blur-translucent lg:w-rail lg:shadow-none',
			searchOpen ? 'top-(--search-panel-height)' : 'top-0'
		]}
		aria-label="Outline"
		data-rail="outline"
	>
		<WriterSectionLabel as="h2" class="mb-xs flex min-h-(--size-control) items-center">
			Outline
		</WriterSectionLabel>
		{#if outline.length === 0}
			<p class="m-0 leading-relaxed">Headings appear here as you write.</p>
		{:else}
			<nav class="-mx-2 grid gap-0.5" aria-label="Manuscript headings">
				<!-- Unkeyed: a heading has no identity across edits, and its row holds no state. -->
				{#each outline as item}
					<button
						aria-label={`${item.label}: jump to heading`}
						class={[
							'w-full truncate rounded-control border-0 bg-transparent px-2 py-1.5 text-left text-muted cursor-pointer hover:bg-wash hover:text-ink transition-colors',
							focusRing
						]}
						style:padding-left={`calc(0.5rem + ${item.level - 1} * var(--spacing-2xs))`}
						type="button"
						onclick={() => onJumpToHeading(item)}
					>
						{item.label}
					</button>
				{/each}
			</nav>
		{/if}
	</aside>
{/if}

{#if notesOpen}
	<aside
		class={[
			'absolute bottom-0 right-0 z-12 flex print:hidden w-[calc(100vw-1rem)] max-w-80 flex-col border-l border-rule bg-page-translucent p-s font-sans text-step-0 text-muted shadow-overlay backdrop-blur-translucent lg:w-rail lg:shadow-none',
			searchOpen ? 'top-(--search-panel-height)' : 'top-0'
		]}
		aria-label="Notes"
		data-rail="notes"
	>
		<div class="mb-xs flex flex-wrap items-center justify-between gap-x-xs gap-y-3xs">
			<WriterSectionLabel as="h2" class="flex min-h-(--size-control) shrink-0 items-center">
				Notes
			</WriterSectionLabel>
			{#if onAddNote}
				<WriterButton type="button" onclick={onAddNote}>
					<WriterIcon icon={NotebookPen} kind="inline" />
					<span>Add manuscript note</span>
				</WriterButton>
			{/if}
		</div>
		<!-- Only the cards scroll, so the heading and "Add manuscript note" stay in reach. -->
		<div
			class="-mx-s -mt-3xs -mb-s min-h-0 flex-1 overflow-auto overscroll-contain px-s pt-3xs pb-s"
		>
			{#if noteViews.length === 0}
				<p class="m-0 leading-relaxed">Add a manuscript note or select text to annotate.</p>
			{:else}
				<div
					class="relative min-h-auto lg:min-h-[calc(100%+var(--note-shift))]"
					style:--note-shift={`${noteShift}px`}
					data-note-list
				>
					{#each noteViews as view (view.note.id)}
						<article
							class="mb-2xs grid min-h-36 gap-3xs rounded-surface border border-rule bg-paper p-2xs shadow-resting transition-[border-color,background-color,box-shadow] data-resolved:bg-transparent data-resolved:shadow-none data-[note=active]:border-accent data-[note=orphaned]:border-mark/60 lg:absolute lg:top-(--note-top) lg:right-0 lg:left-0 lg:mb-0"
							data-note-id={view.note.id}
							data-note={noteState(view)}
							data-resolved={view.note.resolved || undefined}
							style:--note-top={`${view.top}px`}
							onfocusin={() => onActivateNote(view.note.id)}
						>
							<div class="flex items-center gap-2xs">
								{#if view.note.kind === 'annotation'}
									<button
										aria-label={jumpName(view)}
										class={[
											'min-w-0 flex-1 truncate border-0 bg-transparent p-0 text-left text-step--1 cursor-pointer',
											view.orphaned ? 'text-mark' : 'text-muted hover:text-ink',
											focusRing
										]}
										type="button"
										onclick={() => onJumpToNote(view.note.id)}
									>
										{view.label}
									</button>
								{:else}
									<span class="min-w-0 flex-1 truncate text-step--1 font-medium text-muted">
										{view.label}
									</span>
								{/if}
								{#if view.note.resolved}
									<span class="flex shrink-0 items-center gap-1 text-step--1 font-medium text-ink">
										<WriterIcon icon={Check} kind="inline" />
										Resolved
									</span>
								{/if}
							</div>
							{#key editingSessionId}
								<WriterNoteEditor
									autofocus={autofocusNoteId === view.note.id}
									note={view.note}
									onAutofocus={onAutofocusNote}
									onEscape={onEscapeNote}
									onUpdate={onUpdateNote}
								/>
							{/key}
							<div class="flex justify-end gap-3xs">
								{#if view.orphaned}
									<WriterButton
										aria-label={controlName('Reattach', view)}
										type="button"
										onclick={() => onReattachNote(view.note.id)}
									>
										Reattach
									</WriterButton>
								{:else}
									<WriterButton
										aria-label={controlName(view.note.resolved ? 'Reopen' : 'Resolve', view)}
										type="button"
										onclick={() => onResolveNote(view.note.id, !view.note.resolved)}
									>
										{view.note.resolved ? 'Reopen' : 'Resolve'}
									</WriterButton>
								{/if}
								<WriterButton
									destructive
									aria-label={controlName('Delete', view)}
									type="button"
									onclick={() => onDeleteNote(view.note.id)}
								>
									Delete
								</WriterButton>
							</div>
						</article>
					{/each}
				</div>
			{/if}
		</div>
	</aside>
{/if}

{#snippet guideDescription()}Keyboard shortcuts for the application and editor.{/snippet}

<WriterDialog
	open={guideOpen}
	onOpenChange={(open) => {
		if (!open) onCloseGuide();
	}}
	title="Keyboard shortcuts"
	description={guideDescription}
	descriptionHidden
>
	{#each guideScopes as scope, s (scope)}
		{const rows = $derived(help.filter((command) => command.scope === scope))}
		<WriterSectionLabel as="h3" class={s > 0 ? 'mt-s' : ''}>{scope}</WriterSectionLabel>
		<dl class="mt-2xs mb-0">
			{#each rows as command, r (command.label)}
				<!-- While the footer's rule closes the list, the last row drops its own. -->
				<div
					class={[
						'flex flex-wrap items-center justify-between gap-x-s gap-y-3xs border-b border-rule py-2xs',
						s === guideScopes.length - 1 &&
							r === rows.length - 1 &&
							'in-data-overflowing:border-transparent'
					]}
				>
					<dt class="m-0 text-step-0 text-ink">{command.label}</dt>
					<dd class="m-0 ml-auto flex flex-wrap items-center justify-end gap-1">
						{#each parseShortcutKeys(command.shortcut) as key, i (`${command.label}-${key}-${i}`)}
							<WriterKbd>{key}</WriterKbd>
						{/each}
					</dd>
				</div>
			{/each}
		</dl>
	{/each}
	{#snippet footer()}
		<WriterButton
			size="action"
			type="button"
			aria-label="Close keyboard shortcuts"
			onclick={onCloseGuide}
		>
			Close
		</WriterButton>
	{/snippet}
</WriterDialog>
