<script lang="ts">
	import {
		defaultKeymap,
		history,
		historyKeymap,
		indentWithTab,
		insertNewlineAndIndent,
		redo,
		redoDepth,
		selectAll,
		undo,
		undoDepth
	} from '@codemirror/commands';
	import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
	import { ensureSyntaxTree, syntaxHighlighting, syntaxTree } from '@codemirror/language';
	import { setDiagnostics } from '@codemirror/lint';
	import {
		closeSearchPanel,
		openSearchPanel,
		search,
		searchKeymap,
		searchPanelOpen
	} from '@codemirror/search';
	import { EditorSelection, EditorState, Prec } from '@codemirror/state';
	import { EditorView, keymap } from '@codemirror/view';
	import {
		calculateManuscriptStats,
		calculateSelectionStats,
		countWords,
		renderMarkdown,
		resolveSentenceSegmentation,
		type TextRange
	} from '#lib/writing.js';
	import { outlineItems, sidecarName, type OutlineItem } from '#lib/writer-document.js';
	import { createHotkey, createHotkeys, getFormatForDisplay } from '@tanstack/svelte-hotkeys';
	import { Result } from 'effect';
	import { tick, untrack } from 'svelte';
	import type { Attachment } from 'svelte/attachments';
	import {
		createWriterBrowser,
		createWriterDialogs,
		type PendingWriterDialog,
		type WriterDialogBridge
	} from '#lib/writer-browser.js';
	import {
		createWriterController,
		type WriterController,
		type WriterView
	} from '#lib/writer-controller.js';
	import { resolvedAnnotationPassages } from '#lib/writer-editor-rules.js';
	import {
		addNote as addManuscriptNote,
		attachNote,
		createManuscript,
		deleteNote as deleteManuscriptNote,
		editText,
		setNoteResolved,
		updateNoteBody,
		type Manuscript,
		type ManuscriptError,
		type MappedAnchor,
		type RecoveryContext,
		type WriterNote
	} from '#lib/writer-manuscript.js';
	import { prepareWork, type PersistenceIssue } from '#lib/writer-persistence.js';
	import WriterActionDialog from './WriterActionDialog.svelte';
	import WriterButton from './WriterButton.svelte';
	import WriterDialog from './WriterDialog.svelte';
	import WriterNotice from './WriterNotice.svelte';
	import WriterPanels from './WriterPanels.svelte';
	import WriterStatus from './WriterStatus.svelte';
	import WriterToolbar from './WriterToolbar.svelte';
	import { clipboardPlanIsCurrent, type ClipboardContext } from './writer-clipboard';
	import {
		APP_SHORTCUTS,
		clearFormatting,
		deleteSelection,
		fileActionNames,
		insertCodeBlock,
		insertFootnote,
		insertLink,
		insertParagraphBreak,
		markdownFormattingKeymap,
		paragraphNavigationKeymap,
		quotePassage,
		toggleBlockquote,
		toggleBulletList,
		toggleHeading,
		toggleInlineFormat,
		toggleNumberedList,
		toggleTaskList
	} from './writer-commands';
	import {
		createWorkspaceEditorExtensions,
		hemingwayModeField,
		noteRangeForState,
		refreshNotes,
		setFocusScope,
		setHemingwayMode,
		setSyntaxMode,
		setTypewriterMode,
		typewriterModeField
	} from './writer-editor-extensions';
	import { markdownHighlightStyle, writerTheme } from './writer-editor-theme';
	import { analyzeStyle, analyzeSyntax } from './writer-editor-tools';
	import { createWriterPreferences, DEFAULT_ZOOM } from './writer-preferences';
	import { clonedChildren, sanitizedHtml } from './writer-reader-html';
	import {
		createReaderNavController,
		placeFootnotePopover,
		type FootnotePopoverState
	} from './writer-reader-nav';
	import { createZedSearchPanel, openReplacePanel } from './writer-search-panel';
	import { focusRing, raisedFloat } from './writer-styles';
	import type { FocusScope, PartOfSpeech, ReviewCheck, ToolStatus } from './writer-types';
	import {
		buildNoteViews,
		computeDockedNoteTops,
		formatWorkspaceStatus,
		type DockedNoteAnchor
	} from './writer-workspace-presenters';

	const formatForDisplay = getFormatForDisplay();
	const sentenceSegmentation = resolveSentenceSegmentation();
	const RECOVERY_KEY = 'schrijver:recovery:v1';
	const DEFAULT_FILE_NAME = 'Untitled';
	const ZOOM_STEP = 10;
	const footnotePopoverId = $props.id();

	let editor: EditorView | undefined;
	let controller: WriterController | undefined;
	let dialogs: WriterDialogBridge | undefined;
	let writer = $state.raw<WriterView | null>(null);
	// Folder access, fixed per session: read from the browser's capabilities on attach.
	let pickerAvailable = $state(false);
	const fileActions = $derived(fileActionNames(pickerAvailable));
	const manuscript = $derived(writer?.work.manuscript);
	const editingSession = $derived(writer?.work.sessionId);
	const draft = $derived(manuscript?.text ?? '');
	const displayName = $derived(
		(writer?.fileName ?? DEFAULT_FILE_NAME).replace(/\.(?:md|markdown|txt)$/i, '') ||
			DEFAULT_FILE_NAME
	);
	const dirty = $derived(writer?.dirty ?? false);
	let pendingDialogs = $state.raw<readonly PendingWriterDialog[]>([]);
	const pendingDialog = $derived(pendingDialogs[0]);
	let newerSnapshotEdits = $state(false);
	const statusView = $derived(formatWorkspaceStatus(writer, pickerAvailable, newerSnapshotEdits));
	const actionNoticeActions = $derived([
		{ label: fileActions.save, onclick: saveManuscript },
		...(fileActions.saveAs ? [{ label: fileActions.saveAs, onclick: saveManuscriptAs }] : []),
		{ label: fileActions.open, onclick: openManuscript }
	]);
	const recoveryNoticeActions = $derived([
		...(writer?.recovery.observed?.kind === 'readable'
			? [
					{
						label: 'Restore other recovery copy',
						onclick: () => void controller?.restoreRecovery()
					}
				]
			: []),
		writer?.recovery.observed?.kind === 'unreadable'
			? {
					label: 'Discard unreadable recovery copy',
					onclick: () => controller?.discardUnreadable()
				}
			: { label: 'Keep this tab’s work', onclick: () => controller?.keepThisTab() },
		{ label: 'Retry recovery', onclick: () => controller?.flushRecovery() }
	]);

	let outlineOpen = $state(false);
	let notesOpen = $state(false);
	let guideOpen = $state(false);
	let searchOpen = $state(false);
	let readerMode = $state(false);
	let activeNoteId = $state<string | undefined>();
	let autofocusNoteId = $state<string | undefined>();
	let hasTextSelection = $state(false);
	let canUndo = $state(false);
	let canRedo = $state(false);
	let canJumpToTop = $state(false);
	let canJumpToEnd = $state(false);
	const canSelectAll = $derived(draft.length > 0);
	let outline = $state.raw<OutlineItem[]>([]);
	const notes = $derived(manuscript?.notes ?? []);
	let noteTops = $state.raw<Record<string, number>>({});
	let focusMode = $state(false);
	let focusScope = $state<FocusScope>('sentence');
	let typewriterMode = $state(false);
	let hemingwayMode = $state(false);
	let syntaxMode = $state(false);
	let reviewMode = $state(false);
	const syntaxParts = $state<Record<PartOfSpeech, boolean>>({
		Adjective: true,
		Noun: true,
		Adverb: true,
		Verb: true,
		Conjunction: true
	});
	const reviewChecks = $state<Record<ReviewCheck, boolean>>({
		weasel: true,
		illusion: true,
		so: true,
		thereIs: true,
		passive: true,
		adverb: true,
		tooWordy: true,
		cliches: true,
		eprime: false
	});
	let selectedText = $state('');
	let syntaxStatus = $state.raw<ToolStatus>({ kind: 'off' });
	let styleStatus = $state.raw<ToolStatus>({ kind: 'off' });
	let syntaxRanges: Awaited<ReturnType<typeof analyzeSyntax>> = [];
	let syntaxText = '';
	let syntaxRequest = 0;
	let styleRequest = 0;
	let syntaxTimer: ReturnType<typeof setTimeout> | undefined;
	let styleTimer: ReturnType<typeof setTimeout> | undefined;
	let clipboardRequest = 0;
	let clipboardFocusFrame: number | undefined;
	let clipboardStatus = $state('');
	let fallbackInput: HTMLInputElement | undefined;
	let pendingOpenId: string | undefined;
	let actionBarOpen = $state(true);
	let zoomLevel = $state(DEFAULT_ZOOM);
	let preferences: ReturnType<typeof createWriterPreferences> | undefined;
	let metadata: Pick<ReturnType<typeof createWriterBrowser>, 'id' | 'now'> | undefined;
	let loadingManuscript = false;
	let noteRefreshFrame: number | undefined;
	let notePositionFrame: number | undefined;
	let scrollFrame: number | undefined;
	let initialFrame: number | undefined;

	interface ConfirmModalState {
		readonly title: string;
		readonly description: string;
		readonly confirmLabel?: string;
		readonly destructive?: boolean;
	}
	interface AlertModalState {
		readonly title: string;
		readonly description: string;
	}
	let confirmModal = $state.raw<ConfirmModalState | null>(null);
	let confirmResolver: ((value: boolean) => void) | null = null;
	let alertModal = $state.raw<AlertModalState | null>(null);

	let footnotePopover = $state.raw<FootnotePopoverState | null>(null);
	const readerNav = createReaderNavController({
		popoverId: footnotePopoverId,
		getSession: () => editingSession,
		getPopover: () => footnotePopover,
		setPopover: (next) => {
			footnotePopover = next;
		}
	});

	const wordCount = $derived(countWords(draft));
	const noteViews = $derived(buildNoteViews(notes, draft, noteTops));
	const renderedHtml = $derived(renderMarkdown(draft));

	const workspaceEditorExtensions = createWorkspaceEditorExtensions({
		isLoadingManuscript: () => loadingManuscript,
		sentenceSegmentation,
		getSyntaxState: () => ({ status: syntaxStatus, text: syntaxText, ranges: syntaxRanges }),
		getNotes: () => notes,
		getActiveNoteId: () => activeNoteId,
		onActivateNote: activateNote,
		onScheduleNotePositions: scheduleNotePositions
	});

	function showConfirm(options: ConfirmModalState): Promise<boolean> {
		if (!controller) {
			return Promise.resolve(false);
		}
		cancelNoteConfirmation();
		return new Promise((resolve) => {
			confirmResolver = resolve;
			confirmModal = options;
		});
	}

	function cancelNoteConfirmation(): void {
		const resolver = confirmResolver;
		confirmResolver = null;
		confirmModal = null;
		resolver?.(false);
	}

	function handleConfirmResult(confirmed: boolean): void {
		const resolver = confirmResolver;
		confirmResolver = null;
		confirmModal = null;
		resolver?.(confirmed);
		if (!confirmed) {
			editor?.focus();
		}
	}

	function showAlert(description: string, title = 'Notice'): void {
		alertModal = { title, description };
	}

	function handleAlertClose(): void {
		alertModal = null;
		editor?.focus();
	}

	function setActionBarOpen(open: boolean): void {
		actionBarOpen = open;
		preferences?.setActionBar(open);
	}

	function setZoom(nextZoom: number): void {
		zoomLevel = preferences?.setZoom(nextZoom) ?? DEFAULT_ZOOM;
	}

	function zoomIn(): void {
		setZoom(zoomLevel + ZOOM_STEP);
	}

	function zoomOut(): void {
		setZoom(zoomLevel - ZOOM_STEP);
	}

	function zoomReset(): void {
		setZoom(100);
	}

	function handleUndo(): void {
		if (editor) {
			undo(editor);
			editor.focus();
		}
	}

	function handleRedo(): void {
		if (editor) {
			redo(editor);
			editor.focus();
		}
	}

	function clipboardContext(
		view: EditorView,
		operation: 'cut' | 'copy' | 'paste'
	): ClipboardContext | undefined {
		const work = controller?.getView().work;
		if (!work) {
			return undefined;
		}
		return {
			session: work.sessionId,
			revision: work.revision,
			selection: view.state.selection.ranges.map(({ anchor, head }) => ({ anchor, head })),
			mainIndex: view.state.selection.mainIndex,
			editable:
				operation === 'copy' ||
				(!readerMode &&
					!view.state.readOnly &&
					view.state.facet(EditorView.editable) &&
					(!hemingwayMode ||
						(operation === 'paste' &&
							view.state.selection.main.empty &&
							view.state.selection.main.head === view.state.doc.length)))
		};
	}

	async function explicitClipboard(operation: 'cut' | 'copy' | 'paste'): Promise<void> {
		const target = editor;
		const owner = controller;
		if (!target || !owner) {
			return;
		}
		const captured = clipboardContext(target, operation);
		const selection = target.state.selection.main;
		if (!captured || (operation !== 'paste' && selection.empty)) {
			return;
		}
		if (!captured.editable && operation !== 'copy') {
			clipboardStatus = `${operation === 'cut' ? 'Cut' : 'Paste'} unavailable while editing is restricted.`;
			return;
		}
		const request = ++clipboardRequest;
		if (clipboardFocusFrame !== undefined) {
			cancelAnimationFrame(clipboardFocusFrame);
			clipboardFocusFrame = undefined;
		}
		clipboardStatus = operation === 'paste' ? 'Reading clipboard…' : 'Copying…';
		const selected = target.state.sliceDoc(selection.from, selection.to);
		let copied = false;
		const result = await owner.runEditorTask(async () => {
			const clipboard = navigator.clipboard;
			if (
				!clipboard ||
				(operation === 'paste'
					? typeof clipboard.readText !== 'function'
					: typeof clipboard.writeText !== 'function')
			) {
				throw new Error('Clipboard access is unavailable.');
			}
			if (operation === 'paste') {
				return clipboard.readText();
			}
			await clipboard.writeText(selected);
			copied = true;
			return '';
		});
		if (request !== clipboardRequest || editor !== target || controller !== owner) {
			return;
		}
		const current = clipboardContext(target, operation);
		const applicable = current && clipboardPlanIsCurrent(captured, current);
		if (result.kind === 'closed') {
			return;
		}
		if (result.kind === 'stale' || !applicable) {
			clipboardStatus = copied
				? operation === 'cut'
					? 'Copied; deletion cancelled because the editing context changed.'
					: 'Copied captured text; the editing context changed.'
				: 'Clipboard action cancelled because the editing context changed.';
			return;
		}
		if (result.kind === 'failed') {
			clipboardStatus = `${operation === 'paste' ? 'Paste' : operation === 'cut' ? 'Cut' : 'Copy'} failed: ${result.issue.message}`;
			return;
		}
		if (operation === 'paste' && !result.value) {
			clipboardStatus = 'Clipboard is empty.';
			return;
		}
		if (operation !== 'copy') {
			const insert = operation === 'paste' ? result.value : '';
			target.dispatch({
				changes: { from: selection.from, to: selection.to, insert },
				selection: EditorSelection.cursor(selection.from + insert.length),
				scrollIntoView: true,
				userEvent: operation === 'paste' ? 'input.paste' : 'delete.cut'
			});
		}
		clipboardStatus = operation === 'cut' ? 'Cut.' : operation === 'paste' ? 'Pasted.' : 'Copied.';
		const focusContext = clipboardContext(target, operation);
		// Let the originating menu close before restoring focus, then recheck interest.
		await tick();
		if (readerMode || request !== clipboardRequest || editor !== target || controller !== owner) {
			return;
		}
		clipboardFocusFrame = requestAnimationFrame(() => {
			clipboardFocusFrame = undefined;
			const liveContext =
				editor === target && controller === owner ? clipboardContext(target, operation) : undefined;
			if (
				!readerMode &&
				request === clipboardRequest &&
				focusContext &&
				liveContext &&
				clipboardPlanIsCurrent(focusContext, liveContext)
			) {
				target.focus();
			}
		});
	}
	function handleCut(): Promise<void> {
		return explicitClipboard('cut');
	}
	function handleCopy(): Promise<void> {
		return explicitClipboard('copy');
	}
	function handlePaste(): Promise<void> {
		return explicitClipboard('paste');
	}

	function handleDelete(): void {
		if (editor) {
			deleteSelection(editor);
		}
	}

	function handleClearFormatting(): void {
		if (editor) {
			clearFormatting(editor);
		}
	}

	function handleSelectAll(): void {
		if (editor) {
			selectAll(editor);
			editor.focus();
		}
	}

	function createEditorState(text: string, context: RecoveryContext): EditorState {
		const state = EditorState.create({
			doc: text,
			selection: {
				anchor: context.anchor,
				head: context.head
			},
			extensions: [
				history(),
				markdown({
					base: markdownLanguage,
					completeHTMLTags: false,
					pasteURLAsLink: false
				}),
				syntaxHighlighting(markdownHighlightStyle),
				search({ top: true, createPanel: createZedSearchPanel(formatForDisplay) }),
				writerTheme,
				...workspaceEditorExtensions,
				EditorView.lineWrapping,
				EditorView.domEventHandlers({
					scroll: () => {
						scheduleRecovery();
						return false;
					}
				}),
				EditorView.contentAttributes.of({
					'aria-label': 'Markdown manuscript',
					autocapitalize: 'sentences',
					spellcheck: 'true'
				}),
				EditorView.updateListener.of((update) => {
					const nextSearchOpen = searchPanelOpen(update.state);
					if (searchOpen !== nextSearchOpen) {
						searchOpen = nextSearchOpen;
						scheduleNotePositions();
					}

					if (update.docChanged) {
						if (!loadingManuscript) {
							remapNotes(update.startState, update.state, (position, association) =>
								update.changes.mapPos(position, association)
							);
						}
						outline = readOutline(update.state);
					}

					if (update.selectionSet || update.docChanged) {
						hasTextSelection = !update.state.selection.main.empty;
						selectedText = hasTextSelection
							? update.state.doc.sliceString(
									update.state.selection.main.from,
									update.state.selection.main.to
								)
							: '';
						canUndo = undoDepth(update.state) > 0;
						canRedo = redoDepth(update.state) > 0;
						canJumpToTop = update.state.selection.main.anchor > 0;
						canJumpToEnd = update.state.selection.main.anchor < update.state.doc.length;

						if (!loadingManuscript) {
							scheduleRecovery();
						}
					}

					if (
						!loadingManuscript &&
						update.docChanged &&
						update.state.field(typewriterModeField) &&
						update.state.selection.main.head > update.startState.doc.length
					) {
						// CodeMirror clips transaction scroll targets to the previous document length.
						update.view.dispatch({
							effects: EditorView.scrollIntoView(update.state.selection.main.head, { y: 'center' })
						});
					}
				}),
				Prec.highest(
					keymap.of([
						...paragraphNavigationKeymap,
						{ key: 'Enter', run: insertParagraphBreak },
						{
							key: 'Shift-Enter',
							run: insertNewlineAndIndent
						}
					])
				),
				keymap.of([
					indentWithTab,
					{
						key: 'Mod-z',
						run: (view) => view.state.field(hemingwayModeField)
					},
					{
						key: 'Mod-Shift-z',
						run: (view) => view.state.field(hemingwayModeField)
					},
					{
						key: 'Mod-y',
						run: (view) => view.state.field(hemingwayModeField)
					},
					...markdownFormattingKeymap,
					{
						key: 'Mod-h',
						run: (view) => openReplacePanel(view)
					},
					...searchKeymap,
					...defaultKeymap,
					...historyKeymap
				])
			]
		});
		return state.update({
			effects: [
				setFocusScope.of(focusMode ? focusScope : 'all'),
				setTypewriterMode.of(typewriterMode),
				setHemingwayMode.of(hemingwayMode),
				setSyntaxMode.of(syntaxMode)
			],
			filter: false
		}).state;
	}

	function readOutline(state: EditorState): OutlineItem[] {
		return outlineItems(
			state.doc.toString(),
			ensureSyntaxTree(state, state.doc.length, 5000) ?? syntaxTree(state)
		);
	}

	function refreshEditorState(): void {
		if (!editor) {
			return;
		}
		outline = readOutline(editor.state);
		searchOpen = searchPanelOpen(editor.state);
		const selection = editor.state.selection.main;
		hasTextSelection = !selection.empty;
		selectedText = hasTextSelection ? editor.state.sliceDoc(selection.from, selection.to) : '';
		canUndo = undoDepth(editor.state) > 0;
		canRedo = redoDepth(editor.state) > 0;
		canJumpToTop = selection.anchor > 0;
		canJumpToEnd = selection.anchor < editor.state.doc.length;
	}

	const attachEditor: Attachment<HTMLDivElement> = (editorElement) =>
		untrack(() => {
			let mounted = true;
			let sessionSerial = 0;
			let analysisRevision = -1;
			const lateIssues: PersistenceIssue[] = [];
			const reportIssue = (issue: PersistenceIssue): void => {
				lateIssues.push(issue);
				console.error('Writer workspace cleanup issue', issue);
			};
			preferences = createWriterPreferences(() => window.localStorage);
			const initialPreferences = preferences.read();
			actionBarOpen = initialPreferences.actionBarOpen;
			zoomLevel = initialPreferences.zoom;
			const browser = createWriterBrowser(window, document, RECOVERY_KEY);
			metadata = browser;
			pickerAvailable = browser.files.pickerAvailable;
			const work = prepareWork(createManuscript(browser.id()), browser.id(), 0, { kind: 'new' });
			if (Result.isFailure(work)) {
				throw new Error(work.failure.message);
			}
			dialogs = createWriterDialogs();
			const owner = createWriterController(
				{ work: work.success, fileName: DEFAULT_FILE_NAME },
				{
					...browser,
					dialogs,
					lateIssue: reportIssue
				}
			);
			controller = owner;
			const stopDialogs = dialogs.subscribe((requests) => {
				pendingDialogs = requests;
			});
			const stopView = owner.subscribe((view) => {
				writer = view;
				if (editor && analysisRevision !== view.work.revision) {
					analysisRevision = view.work.revision;
					scheduleAnalysis('syntax', 900);
					scheduleAnalysis('style', 900);
				}
				if (!view.dirty) {
					newerSnapshotEdits = false;
				} else if (
					view.action.kind === 'saving' &&
					view.work.revision > view.action.snapshot.revision
				) {
					newerSnapshotEdits = true;
				}
				const change = view.sessionChange;
				if (!editor || !change || change.serial === sessionSerial) {
					return;
				}
				sessionSerial = change.serial;
				if (change.kind === 'retain-history-and-selection') {
					return;
				}
				invalidateEditorWork();
				cancelEditorFrames();
				cancelNoteConfirmation();
				alertModal = null;
				readerNav.dismiss();
				loadingManuscript = true;
				newerSnapshotEdits = false;
				activeNoteId = undefined;
				autofocusNoteId = undefined;
				hasTextSelection = false;
				selectedText = '';
				noteTops = {};
				outlineOpen = view.navigation.outlineOpen;
				notesOpen = view.navigation.notesOpen;
				editor.setState(createEditorState(view.work.manuscript.text, view.navigation));
				editor.scrollDOM.scrollTop = view.navigation.scrollTop;
				loadingManuscript = false;
				refreshEditorState();
				scheduleAnalysis('syntax');
				scheduleAnalysis('style');
				if (!readerMode) {
					editor.focus();
				}
				scheduleNotePositions();
			});
			const installInitial = (): void => {
				if (!mounted) {
					return;
				}
				const view = owner.getView();
				sessionSerial = view.sessionChange?.serial ?? 0;
				outlineOpen = view.navigation.outlineOpen;
				notesOpen = view.navigation.notesOpen;
				activeNoteId = view.navigation.activeNoteId;
				editor = new EditorView({
					parent: editorElement,
					state: createEditorState(view.work.manuscript.text, view.navigation)
				});
				refreshEditorState();
				initialFrame = requestAnimationFrame(() => {
					initialFrame = undefined;
					if (!mounted || !editor) {
						return;
					}
					editor.scrollDOM.scrollTop = view.navigation.scrollTop;
					updateNotePositions();
				});
				void document.fonts.ready.then(() => {
					if (!mounted || !editor) {
						return;
					}
					// Chromium keeps a stale result for the heading markers' container query
					// when the editor mounts at a stored zoom, so evaluate it once more.
					const scroller = editor.scrollDOM;
					scroller.style.containerType = 'normal';
					void scroller.offsetWidth;
					scroller.style.removeProperty('container-type');
				});
				editor.focus();
				scheduleAnalysis('syntax');
				scheduleAnalysis('style');
			};
			if (owner.getView().recovery.observed?.kind === 'readable') {
				void owner.restoreRecovery().then(installInitial);
			} else {
				installInitial();
			}
			return () => {
				mounted = false;
				invalidateEditorWork();
				cancelEditorFrames();
				cancelNoteConfirmation();
				scheduleRecovery();
				owner.flushRecovery();
				stopView();
				stopDialogs();
				pendingOpenId = undefined;
				controller = undefined;
				dialogs = undefined;
				preferences = undefined;
				metadata = undefined;
				void owner.dispose().then(
					(result) => {
						result.issues.forEach(reportIssue);
					},
					(error: unknown) => {
						reportIssue({ kind: 'defect', reason: 'io', message: String(error) });
					}
				);
				editor?.destroy();
				editor = undefined;
			};
		});
	const attachFallbackInput: Attachment<HTMLInputElement> = (input) => {
		fallbackInput = input;

		return () => {
			fallbackInput = undefined;
		};
	};

	createHotkeys(
		[
			{
				hotkey: APP_SHORTCUTS.newManuscript,
				callback: handleNew
			},
			{
				hotkey: APP_SHORTCUTS.open,
				callback: () => void openManuscript()
			},
			{
				hotkey: APP_SHORTCUTS.save,
				callback: () => void saveManuscript()
			},
			{
				hotkey: APP_SHORTCUTS.saveAs,
				callback: () => void saveManuscriptAs()
			},
			{
				hotkey: APP_SHORTCUTS.zoomIn,
				callback: zoomIn
			},
			{
				hotkey: APP_SHORTCUTS.zoomOut,
				callback: zoomOut
			},
			{
				hotkey: APP_SHORTCUTS.zoomReset,
				callback: zoomReset
			},
			{
				hotkey: APP_SHORTCUTS.focus,
				callback: () => setFocusModeValue(!focusMode)
			},
			{
				hotkey: APP_SHORTCUTS.preview,
				callback: () => {
					readerMode = !readerMode;
				}
			},
			{
				hotkey: APP_SHORTCUTS.addNote,
				callback: () => addNote()
			},
			{
				hotkey: APP_SHORTCUTS.outline,
				callback: () => setOutlineOpen(!outlineOpen)
			},
			{
				hotkey: APP_SHORTCUTS.notes,
				// Like the Notes toggle, which reader mode disables.
				callback: () => {
					if (!readerMode) {
						setNotesOpen(!notesOpen);
					}
				}
			},
			{
				hotkey: APP_SHORTCUTS.review,
				callback: () => void setReviewModeValue(!reviewMode)
			},
			{
				hotkey: APP_SHORTCUTS.hemingway,
				callback: () => setHemingwayModeValue(!hemingwayMode)
			},
			{
				hotkey: APP_SHORTCUTS.guide,
				callback: () => {
					guideOpen = !guideOpen;
				}
			}
		],
		{ ignoreInputs: false, preventDefault: true, stopPropagation: true }
	);

	// Let menus and dialogs consume Escape on the document before the workspace.
	createHotkey('Escape', handleEscape, () => ({
		target: window,
		enabled: readerMode || searchOpen,
		ignoreInputs: false,
		preventDefault: false,
		stopPropagation: false
	}));

	async function handleEscape(event: KeyboardEvent): Promise<void> {
		if (event.defaultPrevented) {
			return;
		}

		if (readerMode && footnotePopover) {
			event.preventDefault();
			readerNav.dismiss();
			return;
		}

		if (readerMode) {
			event.preventDefault();
			const target = editor;
			const session = writer?.work.sessionId;
			readerMode = false;
			await tick();
			if (editor === target && writer?.work.sessionId === session) {
				target?.focus();
			}
		} else if (searchOpen && editor) {
			event.preventDefault();
			closeSearchPanel(editor);
			searchOpen = false;
			editor.focus();
		}
	}

	function setFocusScopeValue(nextFocusScope: string): void {
		if (nextFocusScope === 'off') {
			setFocusModeValue(false);
			return;
		}

		if (
			nextFocusScope !== 'all' &&
			nextFocusScope !== 'paragraph' &&
			nextFocusScope !== 'sentence'
		) {
			return;
		}

		focusMode = true;
		focusScope = nextFocusScope;
		editor?.dispatch({ effects: setFocusScope.of(focusScope) });
		scheduleRecovery();
		editor?.focus();
	}

	function setTypewriterModeValue(nextTypewriterMode: boolean): void {
		typewriterMode = nextTypewriterMode;
		editor?.dispatch({ effects: setTypewriterMode.of(typewriterMode) });
		scheduleRecovery();
		editor?.focus();
	}

	function setFocusModeValue(nextFocusMode: boolean): void {
		focusMode = nextFocusMode;
		if (focusMode && focusScope === 'all') {
			focusScope = 'sentence';
		}
		editor?.dispatch({
			effects: [
				setFocusScope.of(focusMode ? focusScope : 'all'),
				setTypewriterMode.of(typewriterMode)
			]
		});
		scheduleRecovery();
		editor?.focus();
	}

	function scrollPositionIntoView(
		view: EditorView,
		pos: number,
		options: { y?: 'nearest' | 'center' | 'start' | 'end'; yMargin?: number } = {
			y: 'nearest',
			yMargin: 48
		},
		attempts = 5
	): void {
		if (scrollFrame !== undefined) {
			cancelAnimationFrame(scrollFrame);
			scrollFrame = undefined;
		}
		const targetPos = Math.max(0, Math.min(pos, view.state.doc.length));
		const isTypewriter = view.state.field(typewriterModeField);
		const isEnd = targetPos === view.state.doc.length;
		const effectiveOptions = isTypewriter
			? { y: 'center' as const }
			: isEnd
				? { y: 'end' as const, yMargin: 48 }
				: options;

		if (!isTypewriter && isEnd) {
			view.scrollDOM.scrollTop = view.scrollDOM.scrollHeight;
		}

		view.dispatch({
			effects: EditorView.scrollIntoView(targetPos, effectiveOptions)
		});

		if (attempts <= 0) {
			return;
		}

		scrollFrame = requestAnimationFrame(() => {
			scrollFrame = undefined;
			if (!editor || editor !== view) {
				return;
			}

			const scroller = view.scrollDOM;
			const scrollerRect = scroller.getBoundingClientRect();
			const coords = view.coordsAtPos(targetPos);

			if (!isTypewriter && isEnd) {
				scroller.scrollTop = scroller.scrollHeight;
			}

			const isVisible =
				coords !== null && coords.top >= scrollerRect.top && coords.bottom <= scrollerRect.bottom;

			if (
				!isVisible ||
				(!isTypewriter &&
					isEnd &&
					scroller.scrollTop < scroller.scrollHeight - scroller.clientHeight - 2)
			) {
				scrollPositionIntoView(view, targetPos, effectiveOptions, attempts - 1);
			}
		});
	}

	function setHemingwayModeValue(nextHemingwayMode: boolean): void {
		hemingwayMode = nextHemingwayMode;

		if (!editor) {
			return;
		}

		if (hemingwayMode) {
			const targetPos = editor.state.doc.length;
			editor.dispatch({
				effects: setHemingwayMode.of(true),
				selection: { anchor: targetPos }
			});
			scrollPositionIntoView(editor, targetPos);
		} else {
			editor.dispatch({ effects: setHemingwayMode.of(false) });
		}

		scheduleRecovery();
		editor.focus();
	}

	function jumpToTop(): void {
		if (!editor) {
			return;
		}

		editor.dispatch({
			selection: { anchor: 0 }
		});
		scrollPositionIntoView(editor, 0, { y: 'start' });
		editor.focus();
	}

	function jumpToEnd(): void {
		if (!editor) {
			return;
		}

		const targetPos = editor.state.doc.length;
		editor.dispatch({
			selection: { anchor: targetPos }
		});
		scrollPositionIntoView(editor, targetPos, { y: 'end' });
		editor.focus();
	}

	function setSyntaxModeValue(nextSyntaxMode: boolean): void {
		syntaxMode = nextSyntaxMode;
		scheduleAnalysis('syntax', 0, true);
		scheduleRecovery();
		editor?.focus();
	}

	function toggleSearch(): void {
		if (!editor) {
			return;
		}

		if (searchPanelOpen(editor.state)) {
			closeSearchPanel(editor);
			searchOpen = false;
			editor.focus();
		} else {
			openSearchPanel(editor);
			searchOpen = true;
		}
		scheduleNotePositions();
	}

	function setReviewModeValue(nextReviewMode: boolean): void {
		reviewMode = nextReviewMode;
		scheduleAnalysis('style', 0, true);
		scheduleRecovery();
		editor?.focus();
	}

	function setSyntaxPartValue(part: PartOfSpeech, checked: boolean): void {
		if (!syntaxMode || syntaxParts[part] === checked) {
			return;
		}
		syntaxParts[part] = checked;
		scheduleAnalysis('syntax', 0, true);
		editor?.focus();
	}

	function setReviewCheckValue(check: ReviewCheck, checked: boolean): void {
		if (!reviewMode || reviewChecks[check] === checked) {
			return;
		}
		reviewChecks[check] = checked;
		scheduleAnalysis('style', 0, true);
		editor?.focus();
	}

	function setOutlineOpen(enabled: boolean): void {
		outlineOpen = enabled;
		scheduleRecovery();
	}

	function setNotesOpen(enabled: boolean): void {
		notesOpen = enabled;
		scheduleRecovery();
		scheduleNotePositions();
	}

	function openManuscript(): void {
		const entry = controller?.open();
		if (entry?.kind === 'input-required') {
			pendingOpenId = entry.id;
			fallbackInput?.click();
		}
	}

	function openFallbackFiles(event: Event): void {
		const input = event.currentTarget;
		if (!(input instanceof HTMLInputElement)) {
			return;
		}
		const files = Array.from(input.files ?? []);
		const markdownFile = files.find((file) => /\.(?:md|markdown|txt)$/i.test(file.name)) ?? files[0];
		const notesFile = markdownFile
			? files.find((file) => file.name === sidecarName(markdownFile.name))
			: undefined;
		const id = pendingOpenId;
		pendingOpenId = undefined;
		if (id) {
			void controller?.completeOpen(id, markdownFile ?? null, notesFile);
		} else if (markdownFile) {
			void controller?.importFiles(markdownFile, notesFile);
		}
		input.value = '';
	}

	function cancelFallbackOpen(): void {
		if (pendingOpenId) {
			void controller?.completeOpen(pendingOpenId, null);
		}
		pendingOpenId = undefined;
	}

	function handleNew(): void {
		void controller?.newManuscript();
	}
	function saveManuscript(): void {
		void controller?.save();
	}
	function saveManuscriptAs(): void {
		void controller?.saveAs();
	}

	function addNote(forceManuscript = false): void {
		if (!editor || !manuscript || !metadata) {
			return;
		}

		const selection = editor.state.selection.main;
		const hasSelection = forceManuscript !== true && !selection.empty;
		const id = metadata.id();
		const added = addManuscriptNote(manuscript, {
			id,
			now: metadata.now(),
			...(hasSelection ? { selection: { from: selection.from, to: selection.to } } : {})
		});
		if (!acceptManuscript(added)) {
			return;
		}
		activeNoteId = id;
		autofocusNoteId = id;
		notesOpen = true;
		notesChanged();
	}

	function addAnnotation(): void {
		if (!editor || editor.state.selection.main.empty) {
			return;
		}

		addNote(false);
	}

	function addManuscriptOnlyNote(): void {
		addNote(true);
	}

	function acceptManuscript(result: Result.Result<Manuscript, ManuscriptError>): boolean {
		if (Result.isFailure(result)) {
			showAlert(result.failure.message, 'Could not update manuscript');
			return false;
		}
		if (!controller || !writer) {
			return false;
		}
		const edited = controller.edit(result.success, writer.work.revision + 1);
		if (Result.isFailure(edited)) {
			showAlert(edited.failure.message, 'Could not update manuscript');
			return false;
		}
		return true;
	}

	function updateNote(id: string, body: string): void {
		if (!manuscript || !metadata) {
			return;
		}
		if (acceptManuscript(updateNoteBody(manuscript, id, body, metadata.now()))) {
			notesChanged();
		}
	}

	function resolveNote(id: string, resolved: boolean): void {
		if (!manuscript || !metadata) {
			return;
		}
		if (acceptManuscript(setNoteResolved(manuscript, id, resolved, metadata.now()))) {
			notesChanged();
		}
	}

	async function deleteNote(id: string): Promise<void> {
		if (!manuscript) {
			return;
		}
		const owner = controller;
		const session = writer?.work.sessionId;
		const note = notes.find((candidate) => candidate.id === id);
		if (!note || !owner || session === undefined) {
			return;
		}
		const isAnnotation = note.kind === 'annotation';
		const passage = quotePassage(note.selection?.quote ?? '');
		const description = passage
			? `Delete annotation on ${passage}?`
			: 'Delete this manuscript note?';

		const confirmed = await showConfirm({
			title: isAnnotation ? 'Delete annotation' : 'Delete manuscript note',
			description,
			confirmLabel: 'Delete',
			destructive: true
		});

		if (!confirmed || controller !== owner || writer?.work.sessionId !== session || !manuscript) {
			return;
		}

		if (!acceptManuscript(deleteManuscriptNote(manuscript, id))) {
			return;
		}

		if (activeNoteId === id) {
			activeNoteId = undefined;
		}

		notesChanged();
	}

	function reattachNote(id: string): void {
		if (!manuscript || !metadata) {
			return;
		}
		const note = notes.find((candidate) => candidate.id === id);
		const selection = editor?.state.selection.main;

		if (!editor || !note || !selection || selection.empty) {
			showAlert('Select text in the editor first to reattach this annotation.', 'Select text');
			return;
		}

		const attached = attachNote(
			manuscript,
			id,
			{ from: selection.from, to: selection.to },
			metadata.now()
		);
		if (acceptManuscript(attached)) {
			notesChanged();
		}
	}

	function focusNote(id: string): void {
		activeNoteId = id;
		notesOpen = true;
		refreshNoteDisplay();
		scheduleRecovery();
	}

	function noteAutofocused(id: string): void {
		if (autofocusNoteId === id) {
			autofocusNoteId = undefined;
		}
	}

	function activateNote(id: string): void {
		focusNote(id);

		const note = notes.find((candidate) => candidate.id === id);
		const range = note ? noteRange(note) : undefined;

		if (range && editor) {
			editor.dispatch({
				selection: { anchor: range.from, head: range.to }
			});
			scrollPositionIntoView(editor, range.from, { y: 'center' });
		} else if (note?.selection && editor) {
			const pos = Math.min(note.selection.from, editor.state.doc.length);
			editor.dispatch({
				selection: { anchor: pos }
			});
			scrollPositionIntoView(editor, pos, { y: 'center' });
		}
	}

	function jumpToHeading(item: OutlineItem): void {
		if (!editor) {
			return;
		}

		editor.dispatch({
			selection: { anchor: item.from }
		});
		scrollPositionIntoView(editor, item.from, { y: 'center' });
		editor.focus();
	}

	function notesChanged(): void {
		refreshNoteDisplay();
		scheduleRecovery();
	}

	function refreshNoteDisplay(): void {
		editor?.dispatch({ effects: refreshNotes.of(undefined) });
		scheduleNotePositions();
	}

	function remapNotes(
		oldState: EditorState,
		newState: EditorState,
		mapPosition: (position: number, association: -1 | 1) => number
	): void {
		if (!manuscript) {
			return;
		}
		const mappings: MappedAnchor[] = [];
		for (const range of resolvedAnnotationPassages(notes, oldState.doc.toString())) {
			const from = mapPosition(range.from, 1);
			const to = Math.max(from, mapPosition(range.to, -1));
			mappings.push({ id: range.id, from, to });
		}
		acceptManuscript(editText(manuscript, newState.doc.toString(), mappings));
		// View plugins ran before this listener accepted the new anchors. Refresh after
		// the transaction completes; coalesce typing frames and cancel on teardown.
		if (noteRefreshFrame === undefined) {
			noteRefreshFrame = requestAnimationFrame(() => {
				noteRefreshFrame = undefined;
				refreshNoteDisplay();
			});
		}
	}

	function noteRange(note: WriterNote): TextRange | undefined {
		if (!editor || !note.selection) {
			return undefined;
		}

		return noteRangeForState(note, editor.state);
	}

	function cancelEditorFrames(): void {
		if (initialFrame !== undefined) {
			cancelAnimationFrame(initialFrame);
			initialFrame = undefined;
		}
		if (noteRefreshFrame !== undefined) {
			cancelAnimationFrame(noteRefreshFrame);
			noteRefreshFrame = undefined;
		}
		if (notePositionFrame !== undefined) {
			cancelAnimationFrame(notePositionFrame);
			notePositionFrame = undefined;
		}
		if (scrollFrame !== undefined) {
			cancelAnimationFrame(scrollFrame);
			scrollFrame = undefined;
		}
	}

	function scheduleNotePositions(): void {
		if (!editor || notePositionFrame !== undefined) {
			return;
		}
		notePositionFrame = requestAnimationFrame(() => {
			notePositionFrame = undefined;
			updateNotePositions();
		});
	}

	function updateNotePositions(): void {
		if (!editor || !notesOpen) {
			return;
		}

		const surface = editor.dom.closest('#writing-surface');

		if (!(surface instanceof HTMLElement)) {
			return;
		}

		const list = surface.querySelector<HTMLElement>('[data-note-list]');
		const rail = list?.closest<HTMLElement>('[data-rail="notes"]');

		if (!list || !rail) {
			return;
		}

		// Cards are placed in the card list. Take the list's settled top: the surface's top,
		// the search panel's measured box, and the list's unscrolled offset inside the rail.
		const searchPanel = searchOpen ? editor.dom.querySelector('.cm-panels-top') : null;
		const searchOffset = searchPanel?.getBoundingClientRect().height ?? 0;
		const listOffset =
			list.getBoundingClientRect().top - rail.getBoundingClientRect().top + rail.scrollTop;
		const listTop = surface.getBoundingClientRect().top + searchOffset + listOffset;
		const docLength = editor.state.doc.length;
		const cardHeights = new Map<string, number>();
		for (const card of list.querySelectorAll<HTMLElement>('[data-note-id]')) {
			const id = card.dataset.noteId;
			if (id) {
				cardHeights.set(id, card.getBoundingClientRect().height);
			}
		}
		const entries: DockedNoteAnchor[] = notes.map((note) => {
			const range = noteRange(note);
			const pos = range ? range.from : note.selection ? Math.min(note.selection.from, docLength) : -1;
			const coordinates = pos >= 0 ? editor?.coordsAtPos(pos) : null;
			const anchorTop = pos === -1 ? 0 : Math.max(0, (coordinates?.top ?? listTop) - listTop);
			return {
				id: note.id,
				pos,
				anchorTop,
				measuredHeight: cardHeights.get(note.id)
			};
		});

		noteTops = computeDockedNoteTops(entries);
	}

	function scheduleRecovery(): void {
		if (!editor || loadingManuscript) {
			return;
		}
		const selection = editor.state.selection.main;
		controller?.navigate({
			anchor: selection.anchor,
			head: selection.head,
			scrollTop: editor.scrollDOM.scrollTop,
			...(activeNoteId !== undefined ? { activeNoteId } : {}),
			outlineOpen,
			notesOpen
		});
	}

	function invalidateEditorWork(): void {
		++clipboardRequest;
		if (clipboardFocusFrame !== undefined) {
			cancelAnimationFrame(clipboardFocusFrame);
			clipboardFocusFrame = undefined;
		}
		clipboardStatus = '';
		++syntaxRequest;
		++styleRequest;
		clearTimeout(syntaxTimer);
		clearTimeout(styleTimer);
		syntaxRanges = [];
		syntaxStatus = { kind: 'off' };
		styleStatus = { kind: 'off' };
	}

	// Keystrokes only invalidate/schedule. The runtime starts work after the quiet period.
	function scheduleAnalysis(tool: 'syntax' | 'style', delay = 0, retry = false): void {
		const syntax = tool === 'syntax';
		const enabled = syntax ? syntaxMode : reviewMode;
		const previous = syntax ? syntaxStatus : styleStatus;
		if (
			(!enabled && previous.kind === 'off') ||
			(enabled && previous.kind === 'failed' && !retry)
		) {
			return;
		}
		const request = syntax ? ++syntaxRequest : ++styleRequest;
		clearTimeout(syntax ? syntaxTimer : styleTimer);
		const status: ToolStatus = { kind: enabled ? 'loading' : 'off' };
		if (syntax) {
			syntaxStatus = status;
			syntaxRanges = [];
		} else {
			styleStatus = status;
		}
		const target = editor;
		const owner = controller;
		if (!target || !owner) {
			return;
		}
		const isCurrent = (): boolean =>
			editor === target &&
			controller === owner &&
			request === (syntax ? syntaxRequest : styleRequest);
		// Controller publication can happen inside CodeMirror's update listener.
		queueMicrotask(() => {
			if (!isCurrent()) {
				return;
			}
			target.dispatch(
				syntax ? { effects: setSyntaxMode.of(syntaxMode) } : setDiagnostics(target.state, [])
			);
		});
		if (status.kind !== 'loading') {
			return;
		}
		const runAnalysis = async (canRetry = true): Promise<void> => {
			if (!isCurrent()) {
				return;
			}
			const text = target.state.doc.toString();
			const parts = { ...syntaxParts };
			const checks = { ...reviewChecks };
			const result = await owner.runEditorTask(async () =>
				syntax
					? { tool: 'syntax' as const, ranges: await analyzeSyntax(text, parts) }
					: { tool: 'style' as const, ranges: await analyzeStyle(text, checks) }
			);
			if (!isCurrent() || result.kind === 'closed' || result.kind === 'stale') {
				return;
			}
			if (result.kind === 'failed') {
				if (canRetry) {
					const retryTimer = setTimeout(() => void runAnalysis(false), 300);
					if (syntax) {
						syntaxTimer = retryTimer;
					} else {
						styleTimer = retryTimer;
					}
					return;
				}
				const failed: ToolStatus = { kind: 'failed', message: result.issue.message };
				if (syntax) {
					syntaxStatus = failed;
				} else {
					styleStatus = failed;
				}
				return;
			}
			if (result.value.tool === 'syntax') {
				syntaxRanges = result.value.ranges;
				syntaxText = text;
				syntaxStatus = { kind: 'ready' };
				target.dispatch({ effects: setSyntaxMode.of(syntaxMode) });
			} else {
				styleStatus = { kind: 'ready' };
				target.dispatch(setDiagnostics(target.state, result.value.ranges));
			}
		};
		const timer = setTimeout(() => void runAnalysis(), delay);
		if (syntax) {
			syntaxTimer = timer;
		} else {
			styleTimer = timer;
		}
	}
</script>

<svelte:head>
	<title>{dirty ? '• ' : ''}{displayName} | schrijver</title>
</svelte:head>

<a
	href="#writing-surface"
	class={[
		'sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-control focus:border focus:border-rule focus:bg-paper focus:px-3 focus:py-1.5 focus:font-sans focus:text-step--1 focus:font-medium focus:text-accent-ink focus:shadow-floating',
		focusRing
	]}
>
	Skip to writing surface
</a>

<div
	class="group grid h-dvh min-h-dvh grid-cols-[minmax(0,1fr)] grid-rows-[auto_minmax(0,1fr)_auto] overflow-hidden bg-page font-mono text-ink"
	data-focused={focusMode && focusScope !== 'all'}
	style:--editor-zoom-factor={zoomLevel / 100}
>
	<div class="min-w-0">
		<div
			class="flex h-6 min-w-0 items-center justify-center border-b border-rule pr-[max(var(--spacing-bar-inset),env(safe-area-inset-right))] pl-[max(var(--spacing-bar-inset),env(safe-area-inset-left))] font-sans text-step--1 font-normal text-muted"
			role="group"
			aria-label="Manuscript header"
		>
			<div class="flex max-w-full min-w-0 items-center gap-2">
				<span class="min-w-0 truncate" title={displayName}>{displayName}</span>
				{#if statusView.saveStatus}<span aria-hidden="true">·</span>{/if}
				<span
					class={statusView.saveStatus ? 'shrink-0 text-ink' : 'sr-only'}
					data-testid="save-status"
					role="status"
					aria-live="polite">{statusView.saveStatus}</span
				>
				{#if statusView.actionLabel}<span aria-hidden="true">·</span>{/if}
				<span
					class={statusView.actionLabel ? 'shrink-0' : 'sr-only'}
					aria-live="polite"
					title={statusView.actionStatus || undefined}
					><span aria-hidden="true">{statusView.actionLabel}</span
					><span id="writer-file-status" aria-label="File status" class="sr-only"
						>{statusView.actionStatus}</span
					></span
				>
			</div>
		</div>
		<WriterToolbar
			{actionBarOpen}
			actionStatus={statusView.actionStatus}
			{clipboardStatus}
			{syntaxStatus}
			{styleStatus}
			onRetrySyntax={() => scheduleAnalysis('syntax', 0, true)}
			onRetryStyle={() => scheduleAnalysis('style', 0, true)}
			{canJumpToEnd}
			{canJumpToTop}
			{canRedo}
			{canSelectAll}
			{canUndo}
			{focusMode}
			{focusScope}
			hasSelection={hasTextSelection}
			{hemingwayMode}
			{notesOpen}
			onActionBarToggle={() => setActionBarOpen(!actionBarOpen)}
			onClearFormatting={handleClearFormatting}
			onCopy={handleCopy}
			onCut={handleCut}
			onDelete={handleDelete}
			onFocusModeChange={setFocusModeValue}
			onFocusScopeChange={setFocusScopeValue}
			onGuideOpen={() => (guideOpen = true)}
			onHemingwayModeChange={setHemingwayModeValue}
			onJumpToEnd={jumpToEnd}
			onJumpToTop={jumpToTop}
			onNew={handleNew}
			onNotesOpenChange={setNotesOpen}
			onOpen={openManuscript}
			onOutlineOpenChange={setOutlineOpen}
			onPaste={handlePaste}
			onReaderModeToggle={() => (readerMode = !readerMode)}
			onRedo={handleRedo}
			onReviewCheckChange={setReviewCheckValue}
			onReviewModeChange={setReviewModeValue}
			onSave={saveManuscript}
			onSaveAs={saveManuscriptAs}
			onSearch={toggleSearch}
			onSelectAll={handleSelectAll}
			onSyntaxModeChange={setSyntaxModeValue}
			onSyntaxPartChange={setSyntaxPartValue}
			onTypewriterModeChange={setTypewriterModeValue}
			onUndo={handleUndo}
			onZoomIn={zoomIn}
			onZoomOut={zoomOut}
			onZoomReset={zoomReset}
			{outlineOpen}
			{pickerAvailable}
			{readerMode}
			{reviewChecks}
			{reviewMode}
			{searchOpen}
			{syntaxMode}
			{syntaxParts}
			{typewriterMode}
		/>

		{#if statusView.actionProblem || statusView.recoveryProblem}
			<aside
				class="flex flex-col gap-2xs border-b border-rule bg-page py-2xs pr-[max(var(--spacing-bar-inset),env(safe-area-inset-right))] pl-[max(var(--spacing-bar-inset),env(safe-area-inset-left))]"
				aria-label="Save and recovery notices"
			>
				{#if statusView.actionProblem}<WriterNotice
						message={statusView.actionProblem}
						actions={actionNoticeActions}
					/>{/if}
				{#if statusView.recoveryProblem}<WriterNotice
						message={statusView.recoveryProblem}
						actions={recoveryNoticeActions}
					/>{/if}
			</aside>
		{/if}
	</div>
	<main
		id="writing-surface"
		tabindex="-1"
		class="@container/writing-surface relative min-h-0 flex-1 overflow-hidden p-0 outline-none"
		aria-label="Writing surface"
	>
		<WriterPanels
			editingSessionId={writer?.work.sessionId}
			{activeNoteId}
			{autofocusNoteId}
			{guideOpen}
			{noteViews}
			{notesOpen}
			onActivateNote={focusNote}
			onAddNote={addManuscriptOnlyNote}
			onAutofocusNote={noteAutofocused}
			onCloseGuide={() => {
				guideOpen = false;
				editor?.focus();
			}}
			onDeleteNote={deleteNote}
			onEscapeNote={() => editor?.focus()}
			onJumpToNote={activateNote}
			onJumpToHeading={jumpToHeading}
			onReattachNote={reattachNote}
			onResolveNote={resolveNote}
			onUpdateNote={updateNote}
			{outline}
			{outlineOpen}
			{pickerAvailable}
			{searchOpen}
		/>
		{#if readerMode}
			<div
				class={[
					'h-full min-h-0 overflow-y-auto',
					outlineOpen && 'lg:pl-rail',
					notesOpen && 'lg:pr-rail'
				]}
				data-reader-mode="true"
				{@attach readerNav.attach}
			>
				<article
					class="prose mx-auto max-w-[70ch] px-(--editor-inline-space) py-(--editor-block-space) font-serif leading-relaxed"
					style:font-size="calc(1.2rem * var(--editor-zoom-factor, 1))"
					{@attach sanitizedHtml(renderedHtml)}
				></article>
			</div>
		{/if}
		{#if readerMode && footnotePopover}
			<div
				id={footnotePopoverId}
				class={[
					'fixed z-50 w-[min(22rem,calc(100vw-2rem))] px-xs py-2xs font-serif text-step-0 leading-relaxed text-ink transition-opacity',
					raisedFloat
				]}
				{@attach placeFootnotePopover(footnotePopover.reference)}
				role="tooltip"
				onpointerenter={() => readerNav.cancelHide()}
				onpointerleave={() => readerNav.dismiss()}
				onfocusin={() => readerNav.cancelHide()}
				onfocusout={() => readerNav.dismiss()}
			>
				<div
					class="prose prose-sm max-h-48 overflow-y-auto overscroll-contain font-serif text-step-0 [&_p]:my-1.5 [&_p:first-child]:mt-0 [&_p:last-child]:mb-0"
					{@attach clonedChildren(footnotePopover.content)}
				></div>
			</div>
		{/if}
		<div
			class={[
				'h-full min-h-0',
				outlineOpen && 'lg:[&_.cm-scroller]:pl-rail',
				notesOpen && 'lg:[&_.cm-scroller]:pr-rail',
				readerMode && 'hidden'
			]}
			{@attach attachEditor}
		></div>
	</main>

	<WriterActionDialog
		pending={pendingDialog}
		{pickerAvailable}
		onAnswer={(id, answer) => {
			dialogs?.answer(id, answer);
		}}
		onClose={() => {
			if (!readerMode) {
				editor?.focus();
			}
		}}
	/>

	<WriterDialog
		open={confirmModal !== null}
		onOpenChange={(open) => {
			if (!open) {
				handleConfirmResult(false);
			}
		}}
		title={confirmModal?.title ?? ''}
		description={confirmDescription}
	>
		{#snippet footer()}
			<WriterButton size="action" type="button" onclick={() => handleConfirmResult(false)}>
				Cancel
			</WriterButton>
			<WriterButton
				variant="primary"
				size="action"
				destructive={confirmModal?.destructive ?? false}
				type="button"
				onclick={() => handleConfirmResult(true)}
			>
				{confirmModal?.confirmLabel ?? 'Confirm'}
			</WriterButton>
		{/snippet}
	</WriterDialog>
	{#snippet confirmDescription()}{confirmModal?.description}{/snippet}

	<WriterDialog
		open={alertModal !== null}
		onOpenChange={(open) => {
			if (!open) {
				handleAlertClose();
			}
		}}
		title={alertModal?.title ?? ''}
		description={alertDescription}
	>
		{#snippet footer()}
			<WriterButton size="action" type="button" onclick={handleAlertClose}>Close</WriterButton>
		{/snippet}
	</WriterDialog>
	{#snippet alertDescription()}{alertModal?.description}{/snippet}

	{#if actionBarOpen}
		<WriterStatus
			disabled={readerMode}
			{wordCount}
			getManuscriptStats={() => calculateManuscriptStats(draft, sentenceSegmentation)}
			hasSelection={hasTextSelection}
			getSelectionStats={() =>
				hasTextSelection && selectedText
					? calculateSelectionStats(selectedText, sentenceSegmentation)
					: undefined}
			onAddAnnotation={addAnnotation}
			onToggleFormat={(format) => editor && toggleInlineFormat(editor, format)}
			onToggleHeading={(level) => editor && toggleHeading(editor, level)}
			onToggleBlockquote={() => editor && toggleBlockquote(editor)}
			onToggleBulletList={() => editor && toggleBulletList(editor)}
			onToggleNumberedList={() => editor && toggleNumberedList(editor)}
			onToggleTaskList={() => editor && toggleTaskList(editor)}
			onInsertLink={() => editor && insertLink(editor)}
			onInsertCodeBlock={() => editor && insertCodeBlock(editor)}
			onInsertFootnote={() => editor && insertFootnote(editor)}
		/>
	{/if}
	<input
		{@attach attachFallbackInput}
		accept=".md,.markdown,.txt,.json,text/markdown,text/plain,application/json"
		aria-label="Open files"
		class="sr-only"
		multiple
		type="file"
		onchange={openFallbackFiles}
		oncancel={cancelFallbackOpen}
	/>
</div>
