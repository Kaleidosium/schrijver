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
