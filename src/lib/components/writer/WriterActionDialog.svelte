<script lang="ts">
	import { Dialog } from 'bits-ui';
	import type { PendingWriterDialog } from '#lib/writer-browser.js';

	let { pending, onAnswer, onClose }: {
		readonly pending: PendingWriterDialog | undefined;
		readonly onAnswer: (id: number, answer: string | null) => void;
		readonly onClose: () => void;
	} = $props();
	const request = $derived(pending?.request);
	const title = $derived(request?.kind === 'replacement' ? 'Unsaved changes' :
		request?.kind === 'reconnect' ? 'Reconnect recovered work' :
		request?.kind === 'manuscript' ? 'Open manuscript' :
		request?.kind === 'name' && request.download ? 'Download manuscript' : 'Save manuscript');
	function answer(choice: string | null): void {
		if (pending) {onAnswer(pending.id, choice);}
	}
</script>

<Dialog.Root open={pending !== undefined} onOpenChange={(open) => { if (!open) answer(null); }}>
	{#if pending && request}
		<Dialog.Portal>
			<Dialog.Overlay class="fixed inset-0 z-50 bg-ink/20 backdrop-blur-xs" />
			<Dialog.Content onCloseAutoFocus={(event) => { event.preventDefault(); onClose(); }} class="fixed top-1/2 left-1/2 z-51 max-h-[85vh] w-[min(28rem,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-md border border-rule bg-paper p-6 font-sans text-ink shadow-lg outline-none">
				<Dialog.Title class="text-[1.1rem] font-bold">{title}</Dialog.Title>
				<Dialog.Description class="mt-2 text-[0.82rem] leading-relaxed text-muted">
					{#if request.kind === 'replacement'}Save unsaved text and notes before {request.intent === 'new' ? 'creating a new manuscript' : request.intent === 'restore' ? 'restoring the other recovery copy' : 'opening another manuscript'}?
					{:else if request.kind === 'reconnect'}The original file pair cannot be confirmed. Keep recovered work and attach this folder, use the disk copy, or cancel.
					{:else if request.kind === 'manuscript'}Select a manuscript to open. Matching notes load automatically.
					{:else}Enter a file name for the manuscript and notes pair.{/if}
				</Dialog.Description>
				{#if request.kind === 'name'}
					{#key pending.id}
						<form onsubmit={(event) => { event.preventDefault(); const name = new FormData(event.currentTarget).get('fileName'); answer(typeof name === 'string' && name.trim() ? name.trim() : null); }}>
							<input required name="fileName" aria-label="File name" class="mt-4 w-full rounded border border-rule bg-page px-3 py-2" placeholder={request.defaultValue} value={request.defaultValue.replace(/\.(?:md|markdown|txt)$/i, '')} />
							<div class="mt-6 flex justify-end gap-3"><button type="button" onclick={() => answer(null)}>Cancel</button><button class="rounded bg-accent px-3 py-1.5 text-paper" type="submit">{request.download ? 'Download' : 'Save'}</button></div>
						</form>
					{/key}
				{:else if request.kind === 'manuscript'}
					<div class="mt-4 grid gap-2">
						{#each request.candidates as candidate (candidate.name)}
							<button class="rounded border border-rule px-3 py-2 text-left" onclick={() => answer(candidate.name)}>{candidate.name}<span class="block text-xs text-muted">{new Date(candidate.modifiedAt).toLocaleString()}</span></button>
						{/each}
					</div>
					<div class="mt-4 text-right"><button onclick={() => answer(null)}>Cancel</button></div>
				{:else}
					<div class="mt-6 flex flex-wrap justify-end gap-3 text-[0.82rem]">
						<button onclick={() => answer('cancel')}>Cancel</button>
						{#if request.kind === 'replacement'}
							<button onclick={() => answer('discard')}>Discard</button>
							<button class="rounded bg-accent px-3 py-1.5 text-paper" onclick={() => answer('save')}>Save</button>
						{:else}
							<button onclick={() => answer('use-disk')}>Use disk copy</button>
							<button class="rounded bg-accent px-3 py-1.5 text-paper" onclick={() => answer('keep-recovered')}>Keep recovered work</button>
						{/if}
					</div>
				{/if}
			</Dialog.Content>
		</Dialog.Portal>
	{/if}
</Dialog.Root>
