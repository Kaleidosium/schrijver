<script lang="ts">
	import WriterButton from './WriterButton.svelte';
	import type { OutlineItem } from '#lib/writer-document.js';
	import { NotebookPen } from '@lucide/svelte';
	import { formatForDisplay } from '@tanstack/svelte-hotkeys';
	import { Dialog } from 'bits-ui';
	import { commandHelp } from './writer-commands';
	import type { NoteView } from './writer-types';
	import { focusRing } from './writer-styles';
	import WriterKbd from './WriterKbd.svelte';
	import WriterNoteEditor from './WriterNoteEditor.svelte';
	import WriterSectionLabel from './WriterSectionLabel.svelte';

	interface Props {
		readonly activeNoteId?: string | undefined;
		readonly autofocusNoteId?: string | undefined;
		readonly editingSessionId: string | undefined;
		readonly guideOpen: boolean;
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

	function parseShortcutKeys(shortcut: string): string[] {
		return formatForDisplay(shortcut, { separatorToken: '|' }).split('|');
	}

	// One state per card: a lost passage outranks the active highlight.
	function noteState(view: NoteView): 'orphaned' | 'active' | undefined {
		if (view.orphaned) {
			return 'orphaned';
		}
		return activeNoteId === view.note.id ? 'active' : undefined;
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
			'absolute bottom-0 left-0 z-12 w-[calc(100vw-1rem)] max-w-80 overflow-auto overscroll-contain border-r border-rule bg-page-translucent p-s font-sans text-step-0 text-muted shadow-overlay backdrop-blur-translucent transition-[top] duration-150 lg:w-rail lg:shadow-none',
			searchOpen ? 'top-(--search-panel-height)' : 'top-0'
		]}
		aria-label="Outline"
		data-rail="outline"
	>
		<WriterSectionLabel as="h2" class="mb-xs flex min-h-(--size-control) items-center">Outline</WriterSectionLabel>
		{#if outline.length === 0}
			<p class="m-0 leading-relaxed">Headings appear here as you write.</p>
		{:else}
			<nav class="-mx-2 grid gap-0.5" aria-label="Manuscript headings">
				{#each outline as item (item.id)}
					<button
						aria-label={`Jump to heading: ${item.label}`}
						class={['w-full truncate rounded-control border-0 bg-transparent px-2 py-1.5 text-left text-muted cursor-pointer hover:bg-wash hover:text-ink transition-colors', focusRing]}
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
			'absolute bottom-0 right-0 z-12 w-[calc(100vw-1rem)] max-w-80 overflow-auto overscroll-contain border-l border-rule bg-page-translucent p-s font-sans text-step-0 text-muted shadow-overlay backdrop-blur-translucent transition-[top] duration-150 lg:w-rail lg:shadow-none',
			searchOpen ? 'top-(--search-panel-height)' : 'top-0'
		]}
		aria-label="Notes"
		data-rail="notes"
	>
		<div class="mb-xs flex flex-wrap items-center justify-between gap-x-xs gap-y-3xs">
			<WriterSectionLabel as="h2" class="flex min-h-(--size-control) shrink-0 items-center">Notes</WriterSectionLabel>
			{#if onAddNote}
				<WriterButton
					type="button"
					onclick={onAddNote}
				>
					<NotebookPen size={12} strokeWidth={2} aria-hidden="true" />
					<span>Add manuscript note</span>
				</WriterButton>
			{/if}
		</div>
		{#if noteViews.length === 0}
			<p class="m-0 leading-relaxed">Add a manuscript note or select text to annotate.</p>
		{:else}
			<div class="relative min-h-auto lg:min-h-full" data-note-list>
				{#each noteViews as view (view.note.id)}
					<article
						class="mb-2xs grid min-h-36 gap-3xs rounded-surface border border-rule bg-paper p-2xs shadow-resting transition-[border-color,background-color,opacity,top,box-shadow] duration-150 data-[note=active]:border-accent data-[note=orphaned]:border-mark/60 data-resolved:opacity-55 lg:absolute lg:right-0 lg:left-0 lg:top-(--note-top) lg:mb-0"
						data-note={noteState(view)}
						data-resolved={view.note.resolved || undefined}
						style:--note-top={`${view.top}px`}
						onfocusin={() => onActivateNote(view.note.id)}
					>
						{#if view.note.kind === 'annotation'}
							<button
								aria-label={controlName('Jump to', view)}
								class={[
									'truncate border-0 bg-transparent p-0 text-left text-step--1 cursor-pointer',
									view.orphaned ? 'text-mark' : 'text-muted hover:text-ink',
									focusRing
								]}
								type="button"
								onclick={() => onJumpToNote(view.note.id)}
							>
								{view.label}
							</button>
						{:else}
							<span class="truncate text-step--1 font-medium text-muted">
								{view.label}
							</span>
						{/if}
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
							<WriterButton destructive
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
	</aside>
{/if}

<Dialog.Root open={guideOpen} onOpenChange={(open) => { if (!open) onCloseGuide(); }}>
	<Dialog.Portal>
		<Dialog.Overlay class="fixed inset-0 z-50 bg-ink/20 backdrop-blur-xs" />
		<Dialog.Content
			class="fixed top-1/2 left-1/2 z-51 max-h-[min(38rem,calc(100svh-2rem))] w-[min(38rem,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 overflow-auto overscroll-contain rounded-surface border border-rule bg-paper p-6 font-sans text-ink shadow-modal outline-none"
		>
			<header class="flex items-center justify-between gap-s">
				<Dialog.Title class="m-0 text-step-2 font-bold text-pretty">Keyboard shortcuts</Dialog.Title>
				<Dialog.Close>
					{#snippet child({ props })}
						<WriterButton {...props} aria-label="Close keyboard shortcuts">Close</WriterButton>
					{/snippet}
				</Dialog.Close>
			</header>
			<Dialog.Description class="sr-only">
				Keyboard shortcuts for the application and editor.
			</Dialog.Description>
			{#each ['App', 'Editor'] as scope (scope)}
				<WriterSectionLabel as="h3" class="mt-s">{scope}</WriterSectionLabel>
				<dl class="mt-2xs mb-0">
					{#each help.filter((command) => command.scope === scope) as command (command.label)}
						<div class="flex flex-wrap items-center justify-between gap-x-s gap-y-3xs border-b border-rule py-2xs">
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
		</Dialog.Content>
	</Dialog.Portal>
</Dialog.Root>
