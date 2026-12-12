<script lang="ts">
	import WriterButton from './WriterButton.svelte';
	import { Dialog } from 'bits-ui';
	import type { PendingWriterDialog } from '#lib/writer-browser.js';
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
		request?.kind === 'name'
			? request.download
				? 'Download manuscript'
				: request.intent === 'save-as'
					? 'Save manuscript as'
					: 'Save manuscript'
			: 'Save manuscript');
	const dateFormatter = new Intl.DateTimeFormat('en-US', {
		month: 'short',
		day: 'numeric',
		hour: 'numeric',
		minute: '2-digit',
		hour12: true
	});
	function formatDate(timestamp: number): string {
		return `Modified ${dateFormatter.format(timestamp)}`;
	}
	function titleOf(name: string): string {
		return name.replace(/\.(?:md|markdown|txt)$/i, '');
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
</script>

{#snippet descriptionText()}
	{#if request?.kind === 'replacement'}{pickerAvailable ? 'Save' : 'Download'} unsaved text and notes before {request.intent === 'new' ? 'creating a new manuscript' : request.intent === 'restore' ? 'restoring the other recovery copy' : 'opening another manuscript'}?
	{:else if request?.kind === 'reconnect'}The original file pair cannot be confirmed. Keep recovered work and attach this folder, use the disk copy, or cancel.
	{:else if request?.kind === 'manuscript'}Select a manuscript to open. Matching notes load automatically.
	{:else if request?.kind === 'name' && request.intent === 'save-as' && !request.download}Enter a file name for the new manuscript and notes pair.
	{:else}Enter a file name for the manuscript and notes pair.{/if}
{/snippet}

{#snippet nameForm()}
	{#if pending && request?.kind === 'name'}
		{#key pending.id}
			<form id={formId} onsubmit={(event) => { event.preventDefault(); const name = new FormData(event.currentTarget).get('fileName'); answer(typeof name === 'string' && name.trim() ? name.trim() : null); }}>
				<input
					bind:this={fileInput}
					required
					name="fileName"
					aria-label="File name"
					class="w-full rounded-control border border-rule bg-page px-3.5 py-2 text-step-0 leading-[1.43] text-ink transition-colors placeholder:text-muted/60 focus:outline-(length:--ring-width) focus:outline-offset-(--ring-offset) focus:outline-ring"
					placeholder={request.defaultValue}
					value={titleOf(request.defaultValue)}
				/>
			</form>
		{/key}
	{/if}
{/snippet}

<!-- Open manuscript keeps its own frame and header Cancel until it moves onto WriterDialog. -->
{#if request?.kind === 'manuscript'}
	<Dialog.Root open onOpenChange={(open) => { if (!open) answer(null); }}>
		<Dialog.Portal>
			<Dialog.Overlay class="fixed inset-0 z-50 bg-ink/20 backdrop-blur-xs" />
			<Dialog.Content onCloseAutoFocus={closeFocus} class="fixed top-1/2 left-1/2 z-51 max-h-[85vh] w-[min(38rem,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-surface border border-rule bg-paper p-6 font-sans text-ink shadow-modal outline-none">
				<header class="flex items-center justify-between gap-s">
					<Dialog.Title class="m-0 text-step-2 font-bold text-pretty text-ink">{title}</Dialog.Title>
					<WriterButton type="button" onclick={() => answer(null)}>Cancel</WriterButton>
				</header>
				<Dialog.Description class="mt-2xs text-step-0 leading-relaxed text-muted">
					{@render descriptionText()}
				</Dialog.Description>
				<div class="mt-s grid gap-2xs">
					{#each request.candidates as candidate (candidate.name)}
						<button
							type="button"
							class={['group @container flex min-w-0 flex-col rounded-surface border border-rule bg-page p-xs text-left transition-colors cursor-pointer hover:border-accent', focusRing]}
							onclick={() => answer(candidate.name)}
							aria-label={candidate.name}
						>
							<div class="flex min-w-0 flex-wrap items-center justify-between gap-x-xs">
								<span class="line-clamp-2 min-w-[min(10ch,100%)] flex-1 basis-0 text-step-0 font-medium text-ink leading-snug wrap-anywhere">
									{titleOf(candidate.name)}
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
			</Dialog.Content>
		</Dialog.Portal>
	</Dialog.Root>
{:else}
	<WriterDialog
		open={pending !== undefined}
		onOpenChange={(open) => { if (!open) answer(null); }}
		{title}
		description={descriptionText}
		initialFocus={request?.kind === 'name' ? fileInput : null}
		children={request?.kind === 'name' ? nameForm : undefined}
		onCloseAutoFocus={closeFocus}
	>
		{#snippet footer()}
			{#if request?.kind === 'name'}
				<WriterButton size="action" type="button" onclick={() => answer(null)}>Cancel</WriterButton>
				<WriterButton variant="primary" size="action" type="submit" form={formId}>
					{request.download ? 'Download' : 'Save'}
				</WriterButton>
			{:else if request}
				<WriterButton size="action" type="button" onclick={() => answer('cancel')}>Cancel</WriterButton>
				{#if request.kind === 'replacement'}
					<WriterButton destructive size="action" type="button" onclick={() => answer('discard')}>Discard</WriterButton>
					<WriterButton variant="primary" size="action" type="button" onclick={() => answer('save')}>
						{pickerAvailable ? 'Save' : 'Download…'}
					</WriterButton>
				{:else}
					<WriterButton size="action" type="button" onclick={() => answer('use-disk')}>Use disk copy</WriterButton>
					<WriterButton variant="primary" size="action" type="button" onclick={() => answer('keep-recovered')}>
						Keep recovered work
					</WriterButton>
				{/if}
			{/if}
		{/snippet}
	</WriterDialog>
{/if}
