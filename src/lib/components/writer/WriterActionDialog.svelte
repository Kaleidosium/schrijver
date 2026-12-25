<script lang="ts">
	import type { Attachment } from 'svelte/attachments';
	import WriterButton from './WriterButton.svelte';
	import type { PendingWriterDialog } from '#lib/writer-browser.js';
	import { manuscriptTitle } from '#lib/writer-document.js';
	import { focusRing } from './writer-styles';
	import WriterDialog from './WriterDialog.svelte';

	let { pending, pickerAvailable, onAnswer, onClose }: {
		readonly pending: PendingWriterDialog | undefined;
		// Without folder access the replacement's Save is a download.
		readonly pickerAvailable: boolean;
		readonly onAnswer: (id: number, answer: string | null) => void;
		readonly onClose: () => void;
	} = $props();
	const request = $derived(pending?.request);
	const title = $derived(request?.kind === 'replacement' ? 'Unsaved changes' :
		request?.kind === 'reconnect' ? 'Reconnect recovered work' :
		request?.kind === 'manuscript' ? 'Open manuscript' :
		request?.kind === 'overwrite' ? (request.reason === 'changed' ? 'Files changed on disk' : 'Replace existing files') :
		request?.kind === 'name'
			? request.download
				? 'Download manuscript'
				: request.intent === 'save-as'
					? 'Save manuscript as'
					: 'Save manuscript'
			: 'Save manuscript');
	const dateFormatter = new Intl.DateTimeFormat(undefined, {
		month: 'short',
		day: 'numeric',
		hour: 'numeric',
		minute: '2-digit'
	});
	function formatDate(timestamp: number): string {
		return `Modified ${dateFormatter.format(timestamp)}`;
	}
	function answer(choice: string | null): void {
		if (pending) {onAnswer(pending.id, choice);}
	}
	function closeFocus(event: Event): void {
		event.preventDefault();
		onClose();
	}
	const formId = $props.id();
	let fileInput = $state<HTMLInputElement | null>(null);
	const attachFileInput: Attachment<HTMLInputElement> = (node) => {
		fileInput = node;
		return () => {
			if (fileInput === node) {
				fileInput = null;
			}
		};
	};
</script>

{#snippet descriptionText()}
	{#if request?.kind === 'replacement'}{pickerAvailable ? 'Save' : 'Download'} unsaved text and notes before {request.intent === 'new' ? 'creating a new manuscript' : request.intent === 'restore' ? 'restoring the other recovery copy' : 'opening another manuscript'}?
	{:else if request?.kind === 'reconnect'}The original file pair cannot be confirmed. Keep recovered work and attach this folder, use the disk copy, or cancel.
	{:else if request?.kind === 'overwrite'}
		<span class="wrap-anywhere">{request.reason === 'changed'
			? `Changed since you opened or last saved: ${request.names.join(', ')}. Saving replaces those changes. To keep them, cancel and save under another name.`
			: `Already in this folder: ${request.names.join(', ')}. Saving replaces what is there. To keep it, cancel and save under another name.`}</span>
	{:else if request?.kind === 'manuscript'}Select a manuscript to open. Matching notes load automatically.
	{:else if request?.kind === 'name' && request.intent === 'save-as' && !request.download}Enter a file name for the new manuscript and notes pair.
	{:else}Enter a file name for the manuscript and notes pair.{/if}
{/snippet}

{#snippet nameForm()}
	{#if pending && request?.kind === 'name'}
		{#key pending.id}
			<form id={formId} onsubmit={(event) => { event.preventDefault(); const name = new FormData(event.currentTarget).get('fileName'); answer(typeof name === 'string' && name.trim() ? name.trim() : null); }}>
				<input
					{@attach attachFileInput}
					required
					name="fileName"
					aria-label="File name"
					autocomplete="off"
					spellcheck="false"
					class="w-full rounded-control border border-rule bg-page px-3.5 py-2 text-field leading-[1.43] text-ink transition-colors placeholder:text-muted focus:outline-(length:--ring-width) focus:outline-offset-(--ring-offset) focus:outline-ring"
					placeholder={request.defaultValue}
					value={manuscriptTitle(request.defaultValue)}
				/>
			</form>
		{/key}
	{/if}
{/snippet}

{#snippet manuscriptCards()}
	{#if request?.kind === 'manuscript'}
		<div class="grid gap-2xs">
			{#each request.candidates as candidate (candidate.name)}
				<button
					type="button"
					class={['group @container flex min-w-0 flex-col rounded-surface border border-rule bg-page p-xs text-left transition-colors cursor-pointer hover:border-accent', focusRing]}
					onclick={() => answer(candidate.name)}
					aria-label={candidate.name}
				>
					<div class="flex min-w-0 flex-wrap items-center justify-between gap-x-xs">
						<span class="line-clamp-2 min-w-[min(10ch,100%)] flex-1 basis-0 text-step-0 font-medium text-ink leading-snug wrap-anywhere">
							{manuscriptTitle(candidate.name)}
						</span>
						{#if candidate.hasNotes}
							<span class="ml-auto max-w-full flex-none text-step--1 font-medium text-accent">Notes found</span>
						{:else}
							<span class="ml-auto max-w-full flex-none text-step--1 text-muted">No notes</span>
						{/if}
					</div>
					<div class="mt-2xs flex min-w-0 flex-wrap items-center justify-between gap-x-xs font-mono text-step--1 text-muted @max-[26rem]:flex-col @max-[26rem]:items-start">
						<span class="min-w-[min(10ch,100%)] flex-1 basis-0 truncate @max-[26rem]:max-w-full @max-[26rem]:flex-none">{candidate.name}</span>
						<span class="max-w-full flex-none truncate">{formatDate(candidate.modifiedAt)}</span>
					</div>
				</button>
			{/each}
		</div>
	{/if}
{/snippet}

<WriterDialog
	open={pending !== undefined}
	onOpenChange={(open) => { if (!open) answer(null); }}
	{title}
	description={descriptionText}
	initialFocus={request?.kind === 'name' ? fileInput : null}
	children={request?.kind === 'name' ? nameForm : request?.kind === 'manuscript' ? manuscriptCards : undefined}
	onCloseAutoFocus={closeFocus}
>
	{#snippet footer()}
		{#if request?.kind === 'name'}
			<WriterButton size="action" type="button" onclick={() => answer(null)}>Cancel</WriterButton>
			<WriterButton variant="primary" size="action" type="submit" form={formId}>
				{request.download ? 'Download' : 'Save'}
			</WriterButton>
		{:else if request?.kind === 'manuscript'}
			<WriterButton size="action" type="button" onclick={() => answer(null)}>Cancel</WriterButton>
		{:else if request}
			<WriterButton size="action" type="button" onclick={() => answer(null)}>Cancel</WriterButton>
			{#if request.kind === 'replacement'}
				<WriterButton destructive size="action" type="button" onclick={() => answer('discard')}>Discard</WriterButton>
				<WriterButton variant="primary" size="action" type="button" onclick={() => answer('save')}>
					{pickerAvailable ? 'Save' : 'Download…'}
				</WriterButton>
			{:else if request.kind === 'overwrite'}
				<WriterButton variant="primary" destructive size="action" type="button" onclick={() => answer('replace')}>Replace</WriterButton>
			{:else}
				<WriterButton size="action" type="button" onclick={() => answer('use-disk')}>Use disk copy</WriterButton>
				<WriterButton variant="primary" size="action" type="button" onclick={() => answer('keep-recovered')}>
					Keep recovered work
				</WriterButton>
			{/if}
		{/if}
	{/snippet}
</WriterDialog>
