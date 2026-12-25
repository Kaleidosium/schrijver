import {
	closeSearchPanel,
	findNext,
	findPrevious,
	getSearchQuery,
	openSearchPanel,
	replaceNext,
	replaceAll,
	SearchQuery,
	selectMatches,
	setSearchQuery
} from '@codemirror/search';
import type { EditorState } from '@codemirror/state';
import type { EditorView, Panel, ViewUpdate } from '@codemirror/view';
import {
	getHotkeyManager,
	type getFormatForDisplay,
	type HotkeyRegistrationHandle
} from '@tanstack/svelte-hotkeys';
import { sentence } from './writer-workspace-presenters';

// The workspace's `getFormatForDisplay()` result, so panel labels follow its platform and layout.
export type FormatForDisplay = ReturnType<typeof getFormatForDisplay>;

export interface MatchStats {
	readonly current: number;
	readonly total: number;
}

export type SearchResult =
	| { readonly kind: 'empty' | 'invalid' }
	| { readonly kind: 'matches'; readonly stats: MatchStats }
	| { readonly kind: 'failed'; readonly message: string };

export function calculateSearchResult(state: EditorState, query: SearchQuery): SearchResult {
	if (!query.search) {
		return { kind: 'empty' };
	}
	if (!query.valid) {
		return { kind: 'invalid' };
	}

	try {
		const cursor = query.getCursor(state);
		let total = 0;
		let current = 0;
		const mainSel = state.selection.main;
		const MAX_MATCHES_TO_COUNT = 1000;

		let iter = cursor.next();
		while (!iter.done) {
			total += 1;
			const match = iter.value;

			if (match.from === mainSel.from && match.to === mainSel.to) {
				current = total;
			} else if (
				current === 0 &&
				mainSel.from >= match.from &&
				mainSel.to <= match.to &&
				!mainSel.empty
			) {
				current = total;
			}

			if (total >= MAX_MATCHES_TO_COUNT) {
				break;
			}
			iter = cursor.next();
		}

		return { kind: 'matches', stats: { current, total } };
	} catch (error) {
		return { kind: 'failed', message: error instanceof Error ? error.message : String(error) };
	}
}

function getSearchPanelHtml(formatForDisplay: FormatForDisplay): string {
	return `
<div class="cm-search-row">
	<div class="cm-search-input-box">
		<input class="cm-textfield cm-search-input-field" name="search" placeholder="Find…" aria-label="Find" main-field="true" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" />
		<button type="button" class="cm-search-toggle-btn cm-search-options-btn" title="Find options" aria-label="Find options">
			<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle vector-effect="non-scaling-stroke" cx="12" cy="12" r="1"/><circle vector-effect="non-scaling-stroke" cx="19" cy="12" r="1"/><circle vector-effect="non-scaling-stroke" cx="5" cy="12" r="1"/></svg>
		</button>
		<div class="cm-search-input-toggles" role="group" aria-label="Find options" popover>
			<button type="button" class="cm-search-toggle-btn" name="case" title="Match case (${formatForDisplay('Mod+Alt+C')})" aria-label="Match case" aria-pressed="false"><span aria-hidden="true">Aa</span></button>
			<button type="button" class="cm-search-toggle-btn cm-search-toggle-word" name="word" title="Match whole word (${formatForDisplay('Mod+Alt+W')})" aria-label="Match whole word" aria-pressed="false"><span class="cm-search-word-label" aria-hidden="true">wd</span></button>
			<button type="button" class="cm-search-toggle-btn" name="re" title="Use regular expression (${formatForDisplay('Mod+Alt+R')})" aria-label="Use regular expression" aria-pressed="false"><span aria-hidden="true">.*</span></button>
		</div>
	</div>
	<div class="cm-search-actions">
		<button type="button" class="cm-button cm-search-action-btn" name="select" title="Select all matches (${formatForDisplay('Alt+Enter')})" aria-label="Select all matches">
			<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path vector-effect="non-scaling-stroke" d="M3 6h18M3 12h18M3 18h18"/></svg>
		</button>
		<div class="cm-search-v-sep" aria-hidden="true"></div>
		<button type="button" class="cm-button cm-search-action-btn" name="prev" title="Previous match (${formatForDisplay('Shift+Enter')})" aria-label="Previous match">
			<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path vector-effect="non-scaling-stroke" d="m15 18-6-6 6-6"/></svg>
		</button>
		<button type="button" class="cm-button cm-search-action-btn" name="next" title="Next match (Enter)" aria-label="Next match">
			<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path vector-effect="non-scaling-stroke" d="m9 18 6-6-6-6"/></svg>
		</button>
		<span class="cm-search-count-badge" aria-live="polite" aria-label="Match count">0/0</span>
	</div>
</div>
<div class="cm-replace-row">
	<div class="cm-search-input-box cm-replace-input-box">
		<input class="cm-textfield cm-search-input-field" name="replace" placeholder="Replace…" aria-label="Replace" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" />
	</div>
	<div class="cm-replace-actions">
		<button type="button" class="cm-button cm-search-action-btn" name="replace" title="Replace next (Enter in replace field)" aria-label="Replace next">
			<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path vector-effect="non-scaling-stroke" d="m15 10 5 5-5 5M4 4v7a4 4 0 0 0 4 4h12"/></svg>
		</button>
		<button type="button" class="cm-button cm-search-action-btn" name="replaceAll" title="Replace all (${formatForDisplay('Alt+Enter')} in replace field)" aria-label="Replace all">
			<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path vector-effect="non-scaling-stroke" d="M14 4c0-1.1.9-2 2-2M20 2a2 2 0 0 1 2 2M22 8a2 2 0 0 1-2 2M16 10a2 2 0 0 1-2-2M3 7l3 3 3-3M6 10V5a3 3 0 0 1 3-3h2M3 17l3 3 3-3M6 20v-5a3 3 0 0 1 3-3h2"/></svg>
		</button>
	</div>
</div>
`;
}

// The panel's markup is static, so a missing part is a programming error.
function part<T extends Element>(root: ParentNode, selector: string, type: new () => T): T {
	const element = root.querySelector(selector);
	if (!(element instanceof type)) {
		throw new Error(`Search panel markup has no ${selector}.`);
	}
	return element;
}

export class ZedSearchPanel implements Panel {
	readonly dom: HTMLElement;
	private readonly view: EditorView;
	private query: SearchQuery;
	private readonly searchField: HTMLInputElement;
	private readonly replaceField: HTMLInputElement | null;
	private readonly caseBtn: HTMLButtonElement;
	private readonly wordBtn: HTMLButtonElement;
	private readonly reBtn: HTMLButtonElement;
	private readonly optionsBtn: HTMLButtonElement;
	private readonly optionsGroup: HTMLElement;
	private readonly countBadge: HTMLSpanElement;
	private readonly listeners = new AbortController();
	private readonly hotkeys: HotkeyRegistrationHandle[];

	constructor(view: EditorView, formatForDisplay: FormatForDisplay) {
		this.view = view;
		const query = (this.query = getSearchQuery(view.state));

		this.dom = document.createElement('div');
		this.dom.className = 'cm-panel cm-search cm-zed-search';
		this.dom.setAttribute('role', 'search');
		this.dom.innerHTML = getSearchPanelHtml(formatForDisplay);

		if (view.state.readOnly) {
			this.dom.querySelector('.cm-replace-row')?.remove();
		}

		this.searchField = part(this.dom, 'input[name="search"]', HTMLInputElement);
		this.replaceField = this.dom.querySelector('input[name="replace"]');
		this.caseBtn = part(this.dom, 'button[name="case"]', HTMLButtonElement);
		this.wordBtn = part(this.dom, 'button[name="word"]', HTMLButtonElement);
		this.reBtn = part(this.dom, 'button[name="re"]', HTMLButtonElement);
		// One set of options: in the Find box while it is wide, and in this popover
		// behind "Find options" while it is narrow (the editor theme's container query).
		this.optionsBtn = part(this.dom, '.cm-search-options-btn', HTMLButtonElement);
		this.optionsGroup = part(this.dom, '.cm-search-input-toggles', HTMLElement);
		this.optionsBtn.popoverTargetElement = this.optionsGroup;
		this.countBadge = part(this.dom, '.cm-search-count-badge', HTMLSpanElement);

		this.searchField.value = query.search;
		if (this.replaceField) {
			this.replaceField.value = query.replace;
		}

		const listenerOptions = { signal: this.listeners.signal };
		this.searchField.addEventListener('input', () => this.commit(), listenerOptions);
		this.replaceField?.addEventListener('input', () => this.commit(), listenerOptions);

		this.caseBtn.addEventListener(
			'click',
			() => this.commit({ caseSensitive: !this.query.caseSensitive }),
			listenerOptions
		);

		this.wordBtn.addEventListener(
			'click',
			() => this.commit({ wholeWord: !this.query.wholeWord }),
			listenerOptions
		);

		this.reBtn.addEventListener(
			'click',
			() => this.commit({ regexp: !this.query.regexp }),
			listenerOptions
		);

		this.dom
			.querySelector('button[name="select"]')
			?.addEventListener('click', () => selectMatches(this.view), listenerOptions);
		this.dom
			.querySelector('button[name="prev"]')
			?.addEventListener('click', () => findPrevious(this.view), listenerOptions);
		this.dom
			.querySelector('button[name="next"]')
			?.addEventListener('click', () => findNext(this.view), listenerOptions);
		this.dom
			.querySelector('button[name="replace"]')
			?.addEventListener('click', () => replaceNext(this.view), listenerOptions);
		this.dom
			.querySelector('button[name="replaceAll"]')
			?.addEventListener('click', () => replaceAll(this.view), listenerOptions);

		const manager = getHotkeyManager();
		const hotkeys = [
			{ hotkey: 'Escape', callback: () => this.closeOptionsOrPanel(), target: this.dom },
			{ hotkey: 'Mod+Alt+C', callback: () => this.caseBtn.click(), target: this.dom },
			{ hotkey: 'Mod+Alt+W', callback: () => this.wordBtn.click(), target: this.dom },
			{ hotkey: 'Mod+Alt+R', callback: () => this.reBtn.click(), target: this.dom },
			{ hotkey: 'Enter', callback: () => findNext(this.view), target: this.searchField },
			{ hotkey: 'Shift+Enter', callback: () => findPrevious(this.view), target: this.searchField },
			{ hotkey: 'Alt+Enter', callback: () => selectMatches(this.view), target: this.searchField },
			{ hotkey: 'Enter', callback: () => replaceNext(this.view), target: this.replaceField },
			{ hotkey: 'Alt+Enter', callback: () => replaceAll(this.view), target: this.replaceField }
		] as const;
		this.hotkeys = hotkeys.flatMap(({ hotkey, callback, target }) =>
			target ? [manager.register(hotkey, callback, { target, ignoreInputs: false })] : []
		);
		this.updateToggleStates();
		this.updateMatchCount();
	}

	/** Escape closes the open options popover, with focus back on its button, before
	 * it closes the panel. */
	private closeOptionsOrPanel(): void {
		if (this.optionsGroup.matches(':popover-open')) {
			this.optionsGroup.hidePopover();
			this.optionsBtn.focus();
			return;
		}
		closeSearchPanel(this.view);
	}

	private updateToggleStates(): void {
		this.caseBtn.setAttribute('aria-pressed', String(this.query.caseSensitive));
		this.wordBtn.setAttribute('aria-pressed', String(this.query.wholeWord));
		this.reBtn.setAttribute('aria-pressed', String(this.query.regexp));
	}

	private updateMatchCount(): void {
		const result = calculateSearchResult(this.view.state, this.query);
		this.searchField.setAttribute('aria-invalid', String(result.kind === 'invalid'));
		if (result.kind === 'invalid') {
			this.countBadge.textContent = 'Invalid';
			this.countBadge.setAttribute('aria-label', 'Invalid regular expression');
			this.countBadge.title = 'Invalid regular expression';
			return;
		}
		if (result.kind === 'failed') {
			this.countBadge.textContent = '—';
			this.countBadge.setAttribute('aria-label', 'Match count unavailable');
			this.countBadge.title = `Match count unavailable. ${sentence(result.message)}`;
			return;
		}
		const stats = result.kind === 'matches' ? result.stats : { current: 0, total: 0 };
		const totalStr = stats.total >= 1000 ? '999+' : String(stats.total);
		this.countBadge.textContent = `${stats.current}/${totalStr}`;
		this.countBadge.setAttribute('aria-label', 'Match count');
		this.countBadge.removeAttribute('title');
	}

	private commit(
		options: { caseSensitive?: boolean; wholeWord?: boolean; regexp?: boolean } = {}
	): void {
		const query = new SearchQuery({
			search: this.searchField.value,
			caseSensitive: this.query.caseSensitive,
			wholeWord: this.query.wholeWord,
			regexp: this.query.regexp,
			...options,
			replace: this.replaceField?.value ?? ''
		});

		if (!query.eq(this.query)) {
			this.query = query;
			this.updateToggleStates();
			this.view.dispatch({ effects: setSearchQuery.of(query) });
		}
		this.updateMatchCount();
	}

	public update(update: ViewUpdate): void {
		for (const tr of update.transactions) {
			for (const effect of tr.effects) {
				if (effect.is(setSearchQuery) && !effect.value.eq(this.query)) {
					this.setQuery(effect.value);
				}
			}
		}

		if (update.docChanged || update.selectionSet) {
			this.updateMatchCount();
		}
	}

	private setQuery(query: SearchQuery): void {
		this.query = query;
		if (this.searchField.value !== query.search) {
			this.searchField.value = query.search;
		}
		if (this.replaceField && this.replaceField.value !== query.replace) {
			this.replaceField.value = query.replace;
		}
		this.updateToggleStates();
		this.updateMatchCount();
	}

	public mount(): void {
		this.searchField.focus();
		this.searchField.select();
		this.updateMatchCount();
	}

	public destroy(): void {
		this.listeners.abort();
		for (const hotkey of this.hotkeys) {
			hotkey.unregister();
		}
	}

	public get pos(): number {
		return 80;
	}

	public get top(): boolean {
		return true;
	}
}

export function createZedSearchPanel(
	formatForDisplay: FormatForDisplay
): (view: EditorView) => Panel {
	return (view) => new ZedSearchPanel(view, formatForDisplay);
}

export function openReplacePanel(view: EditorView): boolean {
	openSearchPanel(view);
	const replaceField = view.dom.querySelector<HTMLInputElement>(
		'.cm-zed-search input[name="replace"]'
	);
	if (replaceField) {
		replaceField.focus();
		replaceField.select();
	}
	return true;
}
