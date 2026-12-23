import type { Text } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';
import type { WriterController } from '#lib/writer-controller.js';

const QUIET_PERIOD_MS = 900;
const RETRY_DELAY_MS = 300;

/** Ranges exist only once an analysis is ready, together with the text they were found in. */
export type ToolAnalysis<Range> =
	| { readonly kind: 'off' | 'loading' }
	| { readonly kind: 'failed'; readonly message: string }
	| { readonly kind: 'ready'; readonly doc: Text; readonly ranges: readonly Range[] };

export interface AnalysisTool<Range> {
	readonly current: ToolAnalysis<Range>;
	/** After an edit: wait for a quiet period. A failed tool stays failed until `restart`. */
	edited(): void;
	/** After a setting change or a retry: run at once. */
	restart(): void;
	/** Drops the current analysis and any pending work. */
	reset(): void;
}

/** One optional writing tool: it owns its debounce, its one retry and its latest result. */
export function createAnalysisTool<Range>(options: {
	readonly enabled: () => boolean;
	readonly target: () =>
		| { readonly view: EditorView; readonly owner: WriterController }
		| undefined;
	readonly analyze: (text: string) => Promise<readonly Range[]>;
	readonly show: (view: EditorView, ranges: readonly Range[]) => void;
}): AnalysisTool<Range> {
	let current = $state.raw<ToolAnalysis<Range>>({ kind: 'off' });
	let timer: ReturnType<typeof setTimeout> | undefined;
	// The identity of the latest request. Anything older may not publish.
	let latest = {};

	function supersede(): object {
		clearTimeout(timer);
		latest = {};
		return latest;
	}

	function schedule(delay: number): void {
		const request = supersede();
		const enabled = options.enabled();
		current = { kind: enabled ? 'loading' : 'off' };
		const target = options.target();
		if (!target) {
			return;
		}
		const { view, owner } = target;
		// Controller publication can happen inside CodeMirror's update listener.
		queueMicrotask(() => {
			if (request === latest) {
				options.show(view, []);
			}
		});
		if (!enabled) {
			return;
		}
		const run = async (canRetry: boolean): Promise<void> => {
			const { doc } = view.state;
			const result = await owner.runEditorTask(() => options.analyze(doc.toString()));
			if (request !== latest || result.kind === 'closed' || result.kind === 'stale') {
				return;
			}
			if (result.kind === 'completed') {
				current = { kind: 'ready', doc, ranges: result.value };
				options.show(view, result.value);
			} else if (canRetry) {
				timer = setTimeout(() => void run(false), RETRY_DELAY_MS);
			} else {
				current = { kind: 'failed', message: result.issue.message };
			}
		};
		timer = setTimeout(() => void run(true), delay);
	}

	return {
		get current() {
			return current;
		},
		edited() {
			if (options.enabled() ? current.kind !== 'failed' : current.kind !== 'off') {
				schedule(QUIET_PERIOD_MS);
			}
		},
		restart() {
			if (options.enabled() || current.kind !== 'off') {
				schedule(0);
			}
		},
		reset() {
			supersede();
			current = { kind: 'off' };
		}
	};
}
