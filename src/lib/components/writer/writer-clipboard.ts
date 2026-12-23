export interface ClipboardContext {
	readonly session: string;
	readonly revision: number;
	readonly selection: readonly { readonly anchor: number; readonly head: number }[];
	readonly mainIndex: number;
	readonly editable: boolean;
}

export function clipboardPlanIsCurrent(
	captured: ClipboardContext,
	current: ClipboardContext
): boolean {
	return (
		captured.editable &&
		current.editable &&
		captured.session === current.session &&
		captured.revision === current.revision &&
		captured.mainIndex === current.mainIndex &&
		captured.selection.length === current.selection.length &&
		captured.selection.every(
			(range, index) =>
				range.anchor === current.selection[index]?.anchor &&
				range.head === current.selection[index]?.head
		)
	);
}

export type ClipboardOperation = 'cut' | 'copy' | 'paste';
export type ClipboardStatus =
	| { readonly kind: 'idle' | 'empty' }
	| { readonly kind: 'restricted' | 'working' | 'done'; readonly operation: ClipboardOperation }
	| { readonly kind: 'failed'; readonly operation: ClipboardOperation; readonly reason: string }
	/** The editing context changed first. `copied` when the text already reached the clipboard. */
	| {
			readonly kind: 'cancelled';
			readonly operation: ClipboardOperation;
			readonly copied: boolean;
	  };

export interface ClipboardStatusView {
	readonly message: string;
	/** The short form beside the Edit menu, or `''` to show none. */
	readonly label: string;
	/** Whether the toolbar stays at full strength in focus mode so this is seen. */
	readonly needsAttention: boolean;
}

const OPERATION_NAMES = {
	cut: { name: 'Cut', done: 'Cut.' },
	copy: { name: 'Copy', done: 'Copied.' },
	paste: { name: 'Paste', done: 'Pasted.' }
} as const satisfies Record<ClipboardOperation, { name: string; done: string }>;

export function formatClipboardStatus(status: ClipboardStatus): ClipboardStatusView {
	switch (status.kind) {
		case 'idle':
			return { message: '', label: '', needsAttention: false };
		case 'empty':
			return { message: 'Clipboard is empty.', label: 'Empty', needsAttention: true };
		case 'restricted':
			return {
				message: `${OPERATION_NAMES[status.operation].name} unavailable while editing is restricted.`,
				label: 'Read only',
				needsAttention: true
			};
		case 'working':
			return status.operation === 'paste'
				? { message: 'Reading clipboard…', label: 'Reading…', needsAttention: false }
				: { message: 'Copying…', label: 'Copying…', needsAttention: false };
		case 'done':
			return { message: OPERATION_NAMES[status.operation].done, label: '', needsAttention: false };
		case 'failed':
			return {
				message: `${OPERATION_NAMES[status.operation].name} failed: ${status.reason}`,
				label: 'Failed',
				needsAttention: true
			};
		case 'cancelled':
			return {
				message: !status.copied
					? 'Clipboard action cancelled because the editing context changed.'
					: status.operation === 'cut'
						? 'Copied; deletion cancelled because the editing context changed.'
						: 'Copied captured text; the editing context changed.',
				label: 'Cancelled',
				needsAttention: true
			};
	}
}
