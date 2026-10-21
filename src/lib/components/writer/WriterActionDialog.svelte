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
</script>

<Dialog.Root open={pending !== undefined} onOpenChange={(open) => { if (!open) answer(null); }}>
	{#if pending && request}
		<Dialog.Portal>
			<Dialog.Overlay class="fixed inset-0 z-50 bg-ink/20 backdrop-blur-xs" />
			<Dialog.Content onCloseAutoFocus={(event) => { event.preventDefault(); onClose(); }} class="fixed top-1/2 left-1/2 z-51 max-h-[85vh] w-[min(38rem,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-md border border-rule bg-paper p-6 font-sans text-ink shadow-[0_16px_40px_rgba(0,0,0,0.08)] outline-none">
				<header class="flex items-center justify-between gap-s">
					<Dialog.Title class="m-0 text-[1.1rem] font-bold text-pretty text-ink">{title}</Dialog.Title>
					{#if request.kind === 'manuscript'}
						<button
							type="button"
							class="cursor-pointer rounded border border-rule bg-paper px-2.5 py-1 text-[0.76rem] font-medium text-muted hover:border-accent hover:text-accent-ink focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-1 transition-colors"
							onclick={() => answer(null)}
						>
							Cancel
						</button>
					{/if}
				</header>
				<Dialog.Description class="mt-2 text-[0.82rem] leading-relaxed text-muted">
					{#if request.kind === 'replacement'}Save unsaved text and notes before {request.intent === 'new' ? 'creating a new manuscript' : request.intent === 'restore' ? 'restoring the other recovery copy' : 'opening another manuscript'}?
					{:else if request.kind === 'reconnect'}The original file pair cannot be confirmed. Keep recovered work and attach this folder, use the disk copy, or cancel.
					{:else if request.kind === 'manuscript'}Select a manuscript to open. Matching notes load automatically.
					{:else if request.kind === 'name' && request.intent === 'save-as'}Enter a file name for the new manuscript and notes pair.
					{:else}Enter a file name for the manuscript and notes pair.{/if}
				</Dialog.Description>
				{#if request.kind === 'name'}
					{#key pending.id}
						<form onsubmit={(event) => { event.preventDefault(); const name = new FormData(event.currentTarget).get('fileName'); answer(typeof name === 'string' && name.trim() ? name.trim() : null); }}>
							<input
								required
								autofocus
								name="fileName"
								aria-label="File name"
								class="mt-4 w-full rounded border border-rule bg-page px-3.5 py-2 text-sm text-ink outline-none transition-colors placeholder:text-muted/60 focus:border-accent focus:ring-1 focus:ring-accent"
								placeholder={request.defaultValue}
								value={titleOf(request.defaultValue)}
							/>
							<div class="mt-6 flex items-center justify-end gap-2">
								<button
									type="button"
									class="cursor-pointer rounded border border-rule bg-paper px-3.5 py-1.5 text-[0.78rem] font-medium text-muted hover:border-accent hover:text-accent-ink focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-1 transition-colors"
									onclick={() => answer(null)}
								>
									Cancel
								</button>
								<button
									class="cursor-pointer rounded border border-accent bg-accent px-3.5 py-1.5 text-[0.78rem] font-medium text-paper hover:bg-accent-ink focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-1 transition-colors"
									type="submit"
								>
									{request.download ? 'Download' : request.intent === 'save-as' ? 'Save as' : 'Save'}
								</button>
							</div>
						</form>
					{/key}
				{:else if request.kind === 'manuscript'}
					<div class="mt-4 grid gap-2">
						{#each request.candidates as candidate (candidate.name)}
							<button
								type="button"
								class="group flex flex-col rounded-md border border-rule bg-page p-3.5 text-left transition-colors cursor-pointer hover:border-accent hover:bg-page/70 focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-1"
								onclick={() => answer(candidate.name)}
								aria-label={candidate.name}
							>
								<div class="flex items-center justify-between gap-2">
									<span class="text-[0.88rem] font-semibold text-ink leading-snug">
										{titleOf(candidate.name)}
									</span>
									{#if candidate.hasNotes}
										<span class="text-[0.76rem] font-medium text-accent">Notes found</span>
									{:else}
										<span class="text-[0.76rem] text-muted">No notes</span>
									{/if}
								</div>
								<div class="mt-2 flex items-center justify-between gap-2 font-mono text-[0.76rem] text-muted">
									<span class="truncate">{candidate.name}</span>
									<span class="shrink-0">{formatDate(candidate.modifiedAt)}</span>
								</div>
							</button>
						{/each}
					</div>
				{:else}
					<div class="mt-6 flex flex-wrap items-center justify-end gap-2">
						<button
							type="button"
							class="cursor-pointer rounded border border-rule bg-paper px-3.5 py-1.5 text-[0.78rem] font-medium text-muted hover:border-accent hover:text-accent-ink focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-1 transition-colors"
							onclick={() => answer('cancel')}
						>
							Cancel
						</button>
						{#if request.kind === 'replacement'}
							<button
								type="button"
								class="cursor-pointer rounded border border-rule bg-paper px-3.5 py-1.5 text-[0.78rem] font-medium text-muted hover:border-mark hover:text-mark focus-visible:outline-2 focus-visible:outline-mark focus-visible:outline-offset-1 transition-colors"
								onclick={() => answer('discard')}
							>
								Discard
							</button>
							<button
								type="button"
								class="cursor-pointer rounded border border-accent bg-accent px-3.5 py-1.5 text-[0.78rem] font-medium text-paper hover:bg-accent-ink focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-1 transition-colors"
								onclick={() => answer('save')}
							>
								Save
							</button>
						{:else}
							<button
								type="button"
								class="cursor-pointer rounded border border-rule bg-paper px-3.5 py-1.5 text-[0.78rem] font-medium text-muted hover:border-accent hover:text-accent-ink focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-1 transition-colors"
								onclick={() => answer('use-disk')}
							>
								Use disk copy
							</button>
							<button
								type="button"
								class="cursor-pointer rounded border border-accent bg-accent px-3.5 py-1.5 text-[0.78rem] font-medium text-paper hover:bg-accent-ink focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-1 transition-colors"
								onclick={() => answer('keep-recovered')}
							>
								Keep recovered work
							</button>
						{/if}
					</div>
				{/if}
			</Dialog.Content>
		</Dialog.Portal>
	{/if}
</Dialog.Root>
