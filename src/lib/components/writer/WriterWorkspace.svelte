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
        undoDepth,
    } from "@codemirror/commands";
    import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
    import { syntaxHighlighting, syntaxTree } from "@codemirror/language";
    import { linter, setDiagnostics, type Diagnostic } from "@codemirror/lint";
    import {
        closeSearchPanel,
        openSearchPanel,
        search,
        searchKeymap,
        searchPanelOpen,
    } from "@codemirror/search";
    import {
        EditorSelection,
        EditorState,
        Prec,
        RangeSetBuilder,
        StateEffect,
        StateField,
        type Transaction,
        type TransactionSpec,
    } from "@codemirror/state";
    import {
        Decoration,
        EditorView,
        keymap,
        ViewPlugin,
        type DecorationSet,
        type ViewUpdate,
    } from "@codemirror/view";
    import {
        activeParagraphRange,
        activeSentenceRange,
        calculateDocumentStats,
        calculateSelectionStats,
        countWords,
        maskMarkdownForProse,
        renderMarkdown,
        type DocumentStats,
        type SelectionStats,
        type TextRange,
    } from "#lib/writing.js";
    import {
        outlineItems,
        sidecarName,
        resolveTextSelector,
        type OutlineItem,
    } from "#lib/writer-document.js";
    import { Dialog } from "bits-ui";
    import { createHotkeys } from "@tanstack/svelte-hotkeys";
    import { tick, untrack } from "svelte";
    import WriterActionDialog from "./WriterActionDialog.svelte";
    import { createWriterController, type WriterController, type WriterView } from "#lib/writer-controller.js";
    import { createWriterBrowser, createWriterDialogs, type PendingWriterDialog, type WriterDialogBridge } from "#lib/writer-browser.js";
    import { prepareWork, type PersistenceIssue } from "#lib/writer-persistence.js";
    import type { Attachment } from "svelte/attachments";
    import {
        markdownHighlightStyle,
        writerTheme,
    } from "./writer-editor-theme";
    import {
        APP_SHORTCUTS,
        clearFormatting,
        deleteSelection,
        insertCodeBlock,
        insertFootnote,
        insertLink,
        insertParagraphBreak,
        paragraphNavigationKeymap,
        toggleBlockquote,
        toggleBulletList,
        toggleHeading,
        toggleInlineFormat,
        toggleNumberedList,
        toggleTaskList,
    } from "./writer-commands";
    import WriterPanels from "./WriterPanels.svelte";
    import { createZedSearchPanel, openReplacePanel } from "./writer-search-panel";
    import WriterStatus from "./WriterStatus.svelte";
    import WriterToolbar from "./WriterToolbar.svelte";
    import type {
        FocusScope,
        NoteView,
        PartOfSpeech,
        ReviewCheck,
    } from "./writer-types";

    import { Result } from "effect";
    import {
        createManuscript,
        addNote as addManuscriptNote,
        updateNoteBody,
        setNoteResolved,
        deleteNote as deleteManuscriptNote,
        attachNote,
        editText,
        type Manuscript,
        type ManuscriptError,
        type WriterNote,
        type MappedAnchor,
        type RecoveryContext,
    } from "#lib/writer-manuscript.js";

    const RECOVERY_KEY = "schrijver:recovery:v1";
    const ACTION_BAR_KEY = "schrijver:action-bar:v1";
    const ZOOM_KEY = "schrijver:zoom:v1";
    const DEFAULT_FILE_NAME = "draft.md";
    const MIN_ZOOM = 50;
    const MAX_ZOOM = 300;
    const ZOOM_STEP = 10;
    type NlpParser = typeof import("compromise").default;
    type WriteGood = typeof import("write-good").default;
    interface CompromiseTerm {
        offset?: { start: number; length: number };
        tags?: string[];
    }
    interface CompromiseMatch {
        terms?: CompromiseTerm[];
    }
    const setFocusScope = StateEffect.define<FocusScope>();
    const focusScopeField = StateField.define<FocusScope>({
        create: () => "all",
        update(value, transaction) {
            for (const effect of transaction.effects) {
                if (effect.is(setFocusScope)) {
                    return effect.value;
                }
            }

            return value;
        },
    });
    const setTypewriterMode = StateEffect.define<boolean>();
    const typewriterModeField = StateField.define<boolean>({
        create: () => false,
        update(value, transaction) {
            for (const effect of transaction.effects) {
                if (effect.is(setTypewriterMode)) {
                    return effect.value;
                }
            }

            return value;
        },
    });
    const typewriterAttributes = EditorView.editorAttributes.compute(
        [typewriterModeField],
        (state) =>
            state.field(typewriterModeField) ? { class: "cm-typewriter" } : {},
    );
    const setHemingwayMode = StateEffect.define<boolean>();
    const hemingwayModeField = StateField.define<boolean>({
        create: () => false,
        update(value, transaction) {
            for (const effect of transaction.effects) {
                if (effect.is(setHemingwayMode)) {
                    return effect.value;
                }
            }

            return value;
        },
    });
    const workspaceScroll = EditorState.transactionExtender.of(
        (transaction) => {
            if (loadingProject) {
                return null;
            }

            const cursorMove =
                transaction.selection !== undefined &&
                transaction.newSelection.ranges.every((range) => range.empty);
            const isTypewriter = transaction.state.field(typewriterModeField);
            const enablingTypewriter = transaction.effects.some(
                (effect) => effect.is(setTypewriterMode) && effect.value,
            );

            if (isTypewriter) {
                if (
                    !transaction.docChanged &&
                    !cursorMove &&
                    !enablingTypewriter
                ) {
                    return null;
                }

                return {
                    effects: EditorView.scrollIntoView(
                        transaction.newSelection.main.head,
                        { y: "center" },
                    ),
                };
            }

            if (!transaction.docChanged && !cursorMove) {
                return null;
            }

            return {
                effects: EditorView.scrollIntoView(
                    transaction.newSelection.main.head,
                    {
                        y: "nearest",
                        yMargin: 48,
                    },
                ),
            };
        },
    );
    const hemingwayFilter = EditorState.transactionFilter.of((transaction) => {
        if (
            !transaction.startState.field(hemingwayModeField) ||
            transaction.effects.some(
                (effect) => effect.is(setHemingwayMode) && !effect.value,
            )
        ) {
            return transaction;
        }

        return filterHemingwayTransaction(transaction);
    });

    function filterHemingwayTransaction(
        transaction: Transaction,
    ): Transaction | TransactionSpec | readonly TransactionSpec[] {
        const documentEnd = transaction.startState.doc.length;
        const resetSelection: TransactionSpec = {
            selection: { anchor: documentEnd },
        };

        if (
            transaction.isUserEvent("undo") ||
            transaction.isUserEvent("redo")
        ) {
            return resetSelection;
        }

        if (transaction.docChanged) {
            const isComposition = transaction.isUserEvent("input.type.compose");
            let isAppend = true;

            transaction.changes.iterChanges((fromA, toA, fromB, toB) => {
                if (
                    toB === fromB ||
                    (isComposition
                        ? toA !== documentEnd
                        : fromA !== documentEnd || toA !== documentEnd)
                ) {
                    isAppend = false;
                }
            });

            if (!isAppend) {
                return resetSelection;
            }

            return [
                transaction,
                {
                    selection: { anchor: transaction.newDoc.length },
                    sequential: true,
                },
            ];
        }

        const selection = transaction.newSelection;

        if (
            transaction.selection !== undefined &&
            (selection.ranges.length !== 1 ||
                !selection.main.empty ||
                selection.main.head !== transaction.newDoc.length)
        ) {
            return [
                transaction,
                {
                    selection: { anchor: transaction.newDoc.length },
                    sequential: true,
                },
            ];
        }

        return transaction;
    }

    const setSyntaxMode = StateEffect.define<boolean>();
    const syntaxModeField = StateField.define<boolean>({
        create: () => false,
        update(value, transaction) {
            for (const effect of transaction.effects) {
                if (effect.is(setSyntaxMode)) {
                    return effect.value;
                }
            }

            return value;
        },
    });
    const dimText = Decoration.mark({ class: "cm-focus-dim" });
    const contextText = Decoration.mark({ class: "cm-focus-context" });
    const syntaxMarks: Record<PartOfSpeech, Decoration> = {
        Adjective: Decoration.mark({ class: "cm-pos cm-pos-adjective" }),
        Noun: Decoration.mark({ class: "cm-pos cm-pos-noun" }),
        Adverb: Decoration.mark({ class: "cm-pos cm-pos-adverb" }),
        Verb: Decoration.mark({ class: "cm-pos cm-pos-verb" }),
        Conjunction: Decoration.mark({ class: "cm-pos cm-pos-conjunction" }),
    };
    const syntaxOrder: PartOfSpeech[] = [
        "Adjective",
        "Noun",
        "Adverb",
        "Verb",
        "Conjunction",
    ];
    const refreshNotes = StateEffect.define<void>();


    let editor: EditorView | undefined;
    let controller: WriterController | undefined;
    let dialogs: WriterDialogBridge | undefined;
    let writer = $state.raw<WriterView | null>(null);
    const manuscript = $derived(writer?.work.manuscript);
    const draft = $derived(manuscript?.text ?? "");
    const fileName = $derived(writer?.fileName ?? DEFAULT_FILE_NAME);
    const dirty = $derived(writer?.dirty ?? false);
    let pendingDialogs = $state.raw<readonly PendingWriterDialog[]>([]);
    const pendingDialog = $derived(pendingDialogs[0]);
    let newerSnapshotEdits = $state(false);
    const newerEdits = $derived(Boolean(writer && dirty && (
        newerSnapshotEdits ||
        writer.work.baseline?.kind === "saved"
    )));
    const saveStatus = $derived(newerEdits ? "Newer edits are unsaved" : dirty ? "Unsaved changes" :
        writer?.work.baseline?.kind === "saved" ? "Saved" : writer?.work.baseline?.kind === "opened" ? "Opened" : "New manuscript");
    const actionStatus = $derived(writer?.action.kind === "saving" ? "Saving snapshot…" :
        writer?.outcome?.kind === "downloads-requested" ? "Downloads requested · work remains unsaved" :
        writer && writer.action.kind !== "idle" ? "Document action in progress…" :
        writer?.work.recoveredFrom && dirty && !writer.work.location ? "Recovered work · save to files when ready" : "");
    const actionProblem = $derived.by(() => {
        const result = writer?.outcome;
        if (result?.kind === "failed") {
            return `Could not complete the ${result.stage} step. ${result.issue.message}${result.cleanupIssue ? ` Cleanup also failed: ${result.cleanupIssue.message}` : ""}`;
        }
        if (result?.kind === "write-failed") {
            return `${result.file === "notes" ? "Markdown committed. " : ""}${result.file === "notes" ? "Notes" : "Markdown"} ${result.step} failed. ${result.change === "entry-unconfirmed" ? "An empty file entry may have been created. " : result.change === "unconfirmed" ? "This file may have changed. " : ""}${result.issue.message}${"cleanupIssue" in result && result.cleanupIssue ? ` Cleanup also failed: ${result.cleanupIssue.message}` : ""} Your current work is retained; retry saving when ready.`;
        }
        return "";
    });
    const recoveryProblem = $derived(writer?.recovery.access === "unavailable" ?
        `Recovery unavailable. ${writer.recovery.issue?.message ?? "Storage could not be accessed."} Editing and file saving remain available.` :
        writer?.recovery.observed?.kind === "unreadable" ? `Unreadable recovery is retained. ${writer.recovery.observed.message}` :
        writer?.recovery.permission === "choice-required" && !(writer.recovery.observed?.kind === "readable" && writer.work.recoveredFrom?.record === writer.recovery.observed.record) ? "The shared recovery copy changed. Choose which work to keep." :
        writer?.recovery.issue ? `Recovery problem: ${writer.recovery.issue.message}` : "");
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
    let canSelectAll = $derived(draft.length > 0);
    let outline = $state.raw<OutlineItem[]>([]);
    const notes = $derived(manuscript?.notes ?? []);
    let noteTops = $state<Record<string, number>>({});
    let focusMode = $state(false);
    let focusScope = $state<FocusScope>("sentence");
    let typewriterMode = $state(false);
    let hemingwayMode = $state(false);
    let syntaxMode = $state(false);
    let reviewMode = $state(false);
    const syntaxParts = $state<Record<PartOfSpeech, boolean>>({
        Adjective: true,
        Noun: true,
        Adverb: true,
        Verb: true,
        Conjunction: true,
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
        eprime: false,
    });
    let selectedText = $state("");
    let nlpParser: NlpParser | undefined;
    let writeGoodRunner: WriteGood | undefined;
    let fallbackInput: HTMLInputElement | undefined;
    let pendingOpenId: string | undefined;
    let actionBarOpen = $state(loadInitialActionBar());
    let zoomLevel = $state(loadInitialZoom());
    let loadingProject = false;
    let noteRefreshFrame: number | undefined;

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
    let confirmModal = $state<ConfirmModalState | null>(null);
    let confirmResolver: ((value: boolean) => void) | null = null;
    let alertModal = $state<AlertModalState | null>(null);

    function showConfirm(options: ConfirmModalState): Promise<boolean> {
        return new Promise((resolve) => {
            confirmResolver = resolve;
            confirmModal = options;
        });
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

    function showAlert(description: string, title = "Notice"): void {
        alertModal = { title, description };
    }

    function handleAlertClose(): void {
        alertModal = null;
        editor?.focus();
    }

    function loadInitialActionBar(): boolean {
        try {
            const raw = localStorage.getItem(ACTION_BAR_KEY);
            return raw !== null ? raw === "true" : true;
        } catch {
            return true;
        }
    }

    function setActionBarOpen(open: boolean): void {
        actionBarOpen = open;
        try {
            localStorage.setItem(ACTION_BAR_KEY, String(open));
        } catch {
            // Ignore
        }
    }

    function loadInitialZoom(): number {
        try {
            const raw = localStorage.getItem(ZOOM_KEY);
            if (raw !== null) {
                const parsed = Number(raw);
                if (!Number.isNaN(parsed) && parsed >= MIN_ZOOM && parsed <= MAX_ZOOM) {
                    return parsed;
                }
            }
        } catch {
            // Ignore
        }
        return 100;
    }

    function setZoom(nextZoom: number): void {
        zoomLevel = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, nextZoom));
        try {
            localStorage.setItem(ZOOM_KEY, String(zoomLevel));
        } catch {
            // Ignore
        }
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

    async function handleCut(): Promise<void> {
        if (!editor) {
            return;
        }
        const selection = editor.state.selection.main;
        if (selection.empty) {
            return;
        }
        await navigator.clipboard.writeText(editor.state.doc.sliceString(selection.from, selection.to)).catch(() => {});
        editor.dispatch({
            changes: { from: selection.from, to: selection.to, insert: "" },
            selection: EditorSelection.cursor(selection.from),
            scrollIntoView: true,
            userEvent: "delete.cut",
        });
        editor.focus();
    }

    async function handleCopy(): Promise<void> {
        if (!editor) {
            return;
        }
        const selection = editor.state.selection.main;
        if (!selection.empty) {
            await navigator.clipboard.writeText(editor.state.doc.sliceString(selection.from, selection.to)).catch(() => {});
            editor.focus();
        }
    }

    async function handlePaste(): Promise<void> {
        if (!editor) {
            return;
        }
        const text = await navigator.clipboard.readText().catch(() => "");
        if (text) {
            const selection = editor.state.selection.main;
            editor.dispatch({
                changes: { from: selection.from, to: selection.to, insert: text },
                selection: EditorSelection.cursor(selection.from + text.length),
                scrollIntoView: true,
                userEvent: "input.paste",
            });
            editor.focus();
        }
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

    interface FootnotePopoverState {
        readonly html: string;
        readonly x: number;
        readonly y: number;
        readonly placement: "top" | "bottom";
    }

    let footnotePopover = $state<FootnotePopoverState | null>(null);
    let footnoteHideTimer: ReturnType<typeof setTimeout> | undefined;

    const attachReaderNav: Attachment<HTMLDivElement> = (node) => {
        let activeTrigger: HTMLElement | null = null;

        const clearHideTimer = () => {
            if (footnoteHideTimer) {
                clearTimeout(footnoteHideTimer);
                footnoteHideTimer = undefined;
            }
        };

        const scheduleHide = () => {
            clearHideTimer();
            footnoteHideTimer = setTimeout(() => {
                footnotePopover = null;
                activeTrigger = null;
            }, 180);
        };

        const onPointerOver = (event: PointerEvent) => {
            const refLink = (event.target as HTMLElement | null)?.closest<HTMLAnchorElement>("a[data-footnote-ref]");
            if (!refLink) {
                return;
            }

            clearHideTimer();
            if (activeTrigger === refLink) {
                return;
            }

            const href = refLink.getAttribute("href");
            if (!href?.startsWith("#")) {
                return;
            }

            const id = href.slice(1);
            const targetElement = document.getElementById(id);
            if (!targetElement) {
                return;
            }

            activeTrigger = refLink;
            const cleanHtml = targetElement.innerHTML
                .replace(/<a[^>]*data-footnote-backref[^>]*>[\s\S]*?<\/a>/gi, "")
                .trim();

            const rect = refLink.getBoundingClientRect();
            const placement = rect.top > 200 ? "top" : "bottom";
            const clampedX = Math.max(160, Math.min(window.innerWidth - 160, rect.left + rect.width / 2));

            footnotePopover = {
                html: cleanHtml,
                x: clampedX,
                y: placement === "top" ? rect.top - 8 : rect.bottom + 8,
                placement,
            };
        };

        const onPointerOut = (event: PointerEvent) => {
            const refLink = (event.target as HTMLElement | null)?.closest("a[data-footnote-ref]");
            if (refLink) {
                scheduleHide();
            }
        };

        const onScroll = () => {
            if (footnotePopover) {
                footnotePopover = null;
                activeTrigger = null;
            }
        };

        const onClick = (event: MouseEvent) => {
            const link = (event.target as HTMLElement | null)?.closest("a");
            if (!link) {
                return;
            }

            const href = link.getAttribute("href");
            if (!href?.startsWith("#")) {
                return;
            }

            event.preventDefault();
            footnotePopover = null;
            activeTrigger = null;
            const id = href.slice(1);
            const targetElement = document.getElementById(id);
            if (targetElement) {
                targetElement.scrollIntoView({
                    behavior: "smooth",
                    block: "nearest",
                });
                targetElement.classList.add("footnote-target-highlight");
                setTimeout(() => {
                    targetElement.classList.remove("footnote-target-highlight");
                }, 600);
            }
        };

        node.addEventListener("pointerover", onPointerOver);
        node.addEventListener("pointerout", onPointerOut);
        node.addEventListener("scroll", onScroll, { passive: true });
        node.addEventListener("click", onClick);

        return () => {
            clearHideTimer();
            node.removeEventListener("pointerover", onPointerOver);
            node.removeEventListener("pointerout", onPointerOut);
            node.removeEventListener("scroll", onScroll);
            node.removeEventListener("click", onClick);
        };
    };
    const documentStats = $derived(calculateDocumentStats(draft));
    const selectionStats = $derived(
        hasTextSelection && selectedText ? calculateSelectionStats(selectedText) : undefined,
    );
    const noteViews = $derived.by(buildNoteViews);
    const renderedHtml = $derived(renderMarkdown(draft));
    function createEditorState(text: string, context: RecoveryContext): EditorState {
        const state = EditorState.create({
                doc: text,
                selection: {
                    anchor: context.anchor,
                    head: context.head,
                },
                extensions: [
                    history(),
                    markdown({
                        base: markdownLanguage,
                        completeHTMLTags: false,
                        pasteURLAsLink: false,
                    }),
                    syntaxHighlighting(markdownHighlightStyle),
                    search({ top: true, createPanel: createZedSearchPanel }),
                    linter(writeGoodDiagnostics, { delay: 900 }),
                    writerTheme,
                    focusScopeField,
                    typewriterModeField,
                    typewriterAttributes,
                    hemingwayModeField,
                    workspaceScroll,
                    hemingwayFilter,
                    syntaxModeField,
                    focusPlugin,
                    syntaxPlugin,
                    headingMarkPlugin,
                    notePlugin,
                    notePositionPlugin,
                    EditorView.lineWrapping,
                    EditorView.domEventHandlers({ scroll: () => { scheduleRecovery(); return false; } }),
                    EditorView.contentAttributes.of({
                        "aria-label": "Markdown manuscript",
                        autocapitalize: "sentences",
                        spellcheck: "true",
                    }),
                    EditorView.updateListener.of((update) => {
                        const nextSearchOpen = searchPanelOpen(update.state);
                        if (searchOpen !== nextSearchOpen) {
                            searchOpen = nextSearchOpen;
                            requestAnimationFrame(updateNotePositions);
                        }

                        if (update.docChanged) {
                            if (!loadingProject) {
                                remapNotes(update.startState, update.state, (position, association) =>
                                    update.changes.mapPos(position, association),
                                );
                            }
                            outline = outlineItems(update.state);

                        }

                        if (update.selectionSet || update.docChanged) {
                            hasTextSelection = !update.state.selection.main.empty;
                            selectedText = hasTextSelection
                                ? update.state.doc.sliceString(
                                      update.state.selection.main.from,
                                      update.state.selection.main.to,
                                  )
                                : "";
                            canUndo = undoDepth(update.state) > 0;
                            canRedo = redoDepth(update.state) > 0;
                            canJumpToTop = update.state.selection.main.anchor > 0;
                            canJumpToEnd = update.state.selection.main.anchor < update.state.doc.length;

                            if (!loadingProject) {scheduleRecovery();}
                        }
                    }),
                    Prec.highest(
                        keymap.of([
                            ...paragraphNavigationKeymap,
                            { key: "Enter", run: insertParagraphBreak },
                            {
                                key: "Shift-Enter",
                                run: insertNewlineAndIndent,
                            },
                        ]),
                    ),
                    keymap.of([
                        indentWithTab,
                        {
                            key: "Mod-z",
                            run: (view) => view.state.field(hemingwayModeField),
                        },
                        {
                            key: "Mod-Shift-z",
                            run: (view) => view.state.field(hemingwayModeField),
                        },
                        {
                            key: "Mod-y",
                            run: (view) => view.state.field(hemingwayModeField),
                        },
                        {
                            key: "Mod-b",
                            run: (view) => toggleInlineFormat(view, "**"),
                        },
                        {
                            key: "Mod-i",
                            run: (view) => toggleInlineFormat(view, "*"),
                        },
                        {
                            key: "Mod-e",
                            run: (view) => toggleInlineFormat(view, "`"),
                        },
                        {
                            key: "Mod-`",
                            run: (view) => toggleInlineFormat(view, "`"),
                        },
                        {
                            key: "Mod-Shift-x",
                            run: (view) => toggleInlineFormat(view, "~~"),
                        },
                        {
                            key: "Mod-k",
                            run: (view) => insertLink(view),
                        },
                        {
                            key: "Mod-Shift-k",
                            run: (view) => insertCodeBlock(view),
                        },
                        {
                            key: "Mod-\\",
                            run: (view) => clearFormatting(view),
                        },
                        {
                            key: "Mod-Alt-1",
                            run: (view) => toggleHeading(view, 1),
                        },
                        {
                            key: "Mod-Alt-2",
                            run: (view) => toggleHeading(view, 2),
                        },
                        {
                            key: "Mod-Alt-3",
                            run: (view) => toggleHeading(view, 3),
                        },
                        {
                            key: "Mod-Alt-4",
                            run: (view) => toggleHeading(view, 4),
                        },
                        {
                            key: "Mod-Alt-5",
                            run: (view) => toggleHeading(view, 5),
                        },
                        {
                            key: "Mod-Alt-6",
                            run: (view) => toggleHeading(view, 6),
                        },
                        {
                            key: "Mod-Alt-0",
                            run: (view) => toggleHeading(view, 0),
                        },
                        {
                            key: "Mod-Shift-8",
                            run: (view) => toggleBulletList(view),
                        },
                        {
                            key: "Mod-Shift-7",
                            run: (view) => toggleNumberedList(view),
                        },
                        {
                            key: "Mod-Shift-c",
                            run: (view) => toggleTaskList(view),
                        },
                        {
                            key: "Mod-h",
                            run: (view) => openReplacePanel(view),
                        },
                        ...searchKeymap,
                        ...defaultKeymap,
                        ...historyKeymap,
                    ]),
                ],
            });
        return state.update({ effects: [
            setFocusScope.of(focusMode ? focusScope : "all"),
            setTypewriterMode.of(typewriterMode),
            setHemingwayMode.of(hemingwayMode),
            setSyntaxMode.of(syntaxMode),
        ], filter: false }).state;
    }

    function refreshEditorState(): void {
        if (!editor) {
            return;
        }
        outline = outlineItems(editor.state);
        searchOpen = searchPanelOpen(editor.state);
        const selection = editor.state.selection.main;
        hasTextSelection = !selection.empty;
        selectedText = hasTextSelection ? editor.state.sliceDoc(selection.from, selection.to) : "";
        canUndo = undoDepth(editor.state) > 0;
        canRedo = redoDepth(editor.state) > 0;
        canJumpToTop = selection.anchor > 0;
        canJumpToEnd = selection.anchor < editor.state.doc.length;
    }

    const attachEditor: Attachment<HTMLDivElement> = (editorElement) => untrack(() => {
        let mounted = true;
        let sessionSerial = 0;
        let initialFrame: number | undefined;
        const lateIssues: PersistenceIssue[] = [];
        const reportIssue = (issue: PersistenceIssue): void => {
            lateIssues.push(issue);
            console.error("Writer workspace cleanup issue", issue);
        };
        const work = prepareWork(createManuscript(crypto.randomUUID()), crypto.randomUUID(), 0, { kind: "new" });
        if (Result.isFailure(work)) {
            throw new Error(work.failure.message);
        }
        dialogs = createWriterDialogs();
        const owner = createWriterController({ work: work.success, fileName: DEFAULT_FILE_NAME }, {
            ...createWriterBrowser(window, document, RECOVERY_KEY), dialogs, lateIssue: reportIssue,
        });
        controller = owner;
        const stopDialogs = dialogs.subscribe((requests) => { pendingDialogs = requests; });
        const stopView = owner.subscribe((view) => {
            writer = view;
            if (!view.dirty) {
                newerSnapshotEdits = false;
            }
            else if (view.action.kind === "saving" && view.work.revision > view.action.snapshot.revision) {
                newerSnapshotEdits = true;
            }
            const change = view.sessionChange;
            if (!editor || !change || change.serial === sessionSerial) {
                return;
            }
            sessionSerial = change.serial;
            if (change.kind === "retain-history-and-selection") {
                return;
            }
            loadingProject = true;
            newerSnapshotEdits = false;
            activeNoteId = undefined;
            autofocusNoteId = undefined;
            hasTextSelection = false;
            selectedText = "";
            noteTops = {};
            outlineOpen = view.navigation.outlineOpen;
            notesOpen = view.navigation.notesOpen;
            editor.setState(createEditorState(view.work.manuscript.text, view.navigation));
            editor.scrollDOM.scrollTop = view.navigation.scrollTop;
            loadingProject = false;
            refreshEditorState();
            if (!readerMode) { editor.focus(); }
            requestAnimationFrame(updateNotePositions);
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
            editor = new EditorView({ parent: editorElement, state: createEditorState(view.work.manuscript.text, view.navigation) });
            refreshEditorState();
            initialFrame = requestAnimationFrame(() => {
                if (!mounted || !editor) {
                    return;
                }
                editor.scrollDOM.scrollTop = view.navigation.scrollTop;
                updateNotePositions();
            });
            editor.focus();
        };
        if (owner.getView().recovery.observed?.kind === "readable") {
            void owner.restoreRecovery().then(installInitial);
        } else {
            installInitial();
        }
        return () => {
            mounted = false;
            scheduleRecovery();
            owner.flushRecovery();
            stopView();
            stopDialogs();
            pendingOpenId = undefined;
            controller = undefined;
            dialogs = undefined;
            void owner.dispose().then((result) => { result.issues.forEach(reportIssue); }, (error: unknown) => {
                reportIssue({ kind: "defect", reason: "io", message: String(error) });
            });
            confirmResolver?.(false);
            confirmResolver = null;
            if (initialFrame !== undefined) {
                cancelAnimationFrame(initialFrame);
            }
            if (noteRefreshFrame !== undefined) {
                cancelAnimationFrame(noteRefreshFrame);
            }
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
                hotkey: APP_SHORTCUTS.newDocument,
                callback: handleNew,
            },
            {
                hotkey: APP_SHORTCUTS.open,
                callback: () => void openProject(),
            },
            {
                hotkey: APP_SHORTCUTS.save,
                callback: () => void saveProject(),
            },
            {
                hotkey: APP_SHORTCUTS.saveAs,
                callback: () => void saveAsProject(),
            },
            {
                hotkey: APP_SHORTCUTS.zoomIn,
                callback: zoomIn,
            },
            {
                hotkey: APP_SHORTCUTS.zoomOut,
                callback: zoomOut,
            },
            {
                hotkey: APP_SHORTCUTS.zoomReset,
                callback: zoomReset,
            },
            {
                hotkey: APP_SHORTCUTS.focus,
                callback: () => setFocusModeValue(!focusMode),
            },
            {
                hotkey: APP_SHORTCUTS.preview,
                callback: () => {
                    readerMode = !readerMode;
                },
            },
            {
                hotkey: APP_SHORTCUTS.addNote,
                callback: () => addNote(),
            },
            {
                hotkey: APP_SHORTCUTS.outline,
                callback: () => setOutlineOpen(!outlineOpen),
            },
            {
                hotkey: APP_SHORTCUTS.review,
                callback: () => void setReviewModeValue(!reviewMode),
            },
            {
                hotkey: APP_SHORTCUTS.hemingway,
                callback: () => setHemingwayModeValue(!hemingwayMode),
            },
            {
                hotkey: APP_SHORTCUTS.guide,
                callback: () => {
                    guideOpen = !guideOpen;
                },
            },
        ],
        { ignoreInputs: false, preventDefault: true, stopPropagation: true },
    );

    async function handleEscape(event: KeyboardEvent): Promise<void> {
        // Menus and dialogs handle Escape on the document before this window handler.
        if (event.key !== "Escape" || event.defaultPrevented) {
            return;
        }

        if (readerMode) {
            event.preventDefault();
            readerMode = false;
            await tick();
            editor?.focus();
        } else if (searchOpen && editor) {
            event.preventDefault();
            closeSearchPanel(editor);
            searchOpen = false;
            editor.focus();
        }
    }

    function setFocusScopeValue(nextFocusScope: string): void {
        if (nextFocusScope === "off") {
            setFocusModeValue(false);
            return;
        }

        if (
            nextFocusScope !== "all" &&
            nextFocusScope !== "paragraph" &&
            nextFocusScope !== "sentence"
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
        if (focusMode && focusScope === "all") {
            focusScope = "sentence";
        }
        editor?.dispatch({
            effects: [
                setFocusScope.of(focusMode ? focusScope : "all"),
                setTypewriterMode.of(typewriterMode),
            ],
        });
        scheduleRecovery();
        editor?.focus();
    }

    function scrollPositionIntoView(
        view: EditorView,
        pos: number,
        options: { y?: "nearest" | "center" | "start" | "end"; yMargin?: number } = { y: "nearest", yMargin: 48 },
        attempts = 5,
    ): void {
        const targetPos = Math.max(0, Math.min(pos, view.state.doc.length));
        const isTypewriter = view.state.field(typewriterModeField);
        const isEnd = targetPos === view.state.doc.length;
        const effectiveOptions = isTypewriter
            ? ({ y: "center" as const })
            : isEnd
              ? ({ y: "end" as const, yMargin: 48 })
              : options;

        if (!isTypewriter && isEnd) {
            view.scrollDOM.scrollTop = view.scrollDOM.scrollHeight;
        }

        view.dispatch({
            effects: EditorView.scrollIntoView(targetPos, effectiveOptions),
        });

        if (attempts <= 0) {
            return;
        }

        requestAnimationFrame(() => {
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
                coords !== null &&
                coords.top >= scrollerRect.top &&
                coords.bottom <= scrollerRect.bottom;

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
                selection: { anchor: targetPos },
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
            selection: { anchor: 0 },
        });
        scrollPositionIntoView(editor, 0, { y: "start" });
        editor.focus();
    }

    function jumpToEnd(): void {
        if (!editor) {
            return;
        }

        const targetPos = editor.state.doc.length;
        editor.dispatch({
            selection: { anchor: targetPos },
        });
        scrollPositionIntoView(editor, targetPos, { y: "end" });
        editor.focus();
    }

    async function setSyntaxModeValue(nextSyntaxMode: boolean): Promise<void> {
        syntaxMode = nextSyntaxMode;
        editor?.dispatch({ effects: setSyntaxMode.of(syntaxMode) });

        if (syntaxMode && !nlpParser) {
            nlpParser = (await import("compromise")).default;
            editor?.dispatch({ effects: setSyntaxMode.of(syntaxMode) });
        }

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
        requestAnimationFrame(updateNotePositions);
    }

    async function setReviewModeValue(nextReviewMode: boolean): Promise<void> {
        if (!editor) {
            reviewMode = nextReviewMode;
            return;
        }

        reviewMode = nextReviewMode;
        scheduleRecovery();

        if (!reviewMode) {
            editor.dispatch(setDiagnostics(editor.state, []));
            editor.focus();
            return;
        }

        const diagnostics = await writeGoodDiagnostics(editor);

        if (reviewMode) {
            editor.dispatch(setDiagnostics(editor.state, diagnostics));
        }

        editor.focus();
    }

    function setSyntaxPartValue(part: PartOfSpeech, checked: boolean): void {
        if (!syntaxMode || syntaxParts[part] === checked) {
            return;
        }

        syntaxParts[part] = checked;
        scheduleRecovery();
        editor?.dispatch({ effects: setSyntaxMode.of(syntaxMode) });
        editor?.focus();
    }

    async function setReviewCheckValue(
        check: ReviewCheck,
        checked: boolean,
    ): Promise<void> {
        if (!reviewMode || reviewChecks[check] === checked) {
            return;
        }

        reviewChecks[check] = checked;
        scheduleRecovery();

        if (reviewMode && editor) {
            editor.dispatch(
                setDiagnostics(
                    editor.state,
                    await writeGoodDiagnostics(editor),
                ),
            );
            editor.focus();
        }
    }

    function setOutlineOpen(enabled: boolean): void {
        outlineOpen = enabled;
        scheduleRecovery();
    }

    function setNotesOpen(enabled: boolean): void {
        notesOpen = enabled;
        scheduleRecovery();
        requestAnimationFrame(updateNotePositions);
    }

    function openProject(): void {
        const entry = controller?.open();
        if (entry?.kind === "input-required") {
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
        const markdown = files.find((file) => /\.(?:md|markdown|txt)$/i.test(file.name)) ?? files[0];
        const notes = markdown ? files.find((file) => file.name === sidecarName(markdown.name)) : undefined;
        const id = pendingOpenId;
        pendingOpenId = undefined;
        if (id) {
            void controller?.completeOpen(id, markdown ?? null, notes);
        }
        else if (markdown) {
            void controller?.importFiles(markdown, notes);
        }
        input.value = "";
    }

    function cancelFallbackOpen(): void {
        if (pendingOpenId) {
            void controller?.completeOpen(pendingOpenId, null);
        }
        pendingOpenId = undefined;
    }

    function handleNew(): void { void controller?.newManuscript(); }
    function saveProject(): void { void controller?.save(); }
    function saveAsProject(): void { void controller?.saveAs(); }
    function manuscriptLabel(name: string): string { return name.replace(/\.(?:md|markdown|txt)$/i, ""); }

    function addNote(forceDocument = false): void {
        if (!editor || !manuscript) {
            return;
        }

        const selection = editor.state.selection.main;
        const hasSelection = forceDocument !== true && !selection.empty;
        const id = crypto.randomUUID();
        const added = addManuscriptNote(manuscript, {
            id,
            now: new Date().toISOString(),
            ...(hasSelection ? { selection: { from: selection.from, to: selection.to } } : {}),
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

    function addDocumentNote(): void {
        addNote(true);
    }

    function acceptManuscript(result: Result.Result<Manuscript, ManuscriptError>): boolean {
        if (Result.isFailure(result)) {
            showAlert(result.failure.message, "Could not update manuscript");
            return false;
        }
        if (!controller || !writer) {
            return false;
        }
        const edited = controller.edit(result.success, writer.work.revision + 1);
        if (Result.isFailure(edited)) {
            showAlert(edited.failure.message, "Could not update manuscript");
            return false;
        }
        return true;
    }

    function updateNote(id: string, body: string): void {
        if (!manuscript) {
            return;
        }
        if (acceptManuscript(updateNoteBody(manuscript, id, body, new Date().toISOString()))) {
            notesChanged();
        }
    }

    function resolveNote(id: string, resolved: boolean): void {
        if (!manuscript) {
            return;
        }
        if (acceptManuscript(setNoteResolved(manuscript, id, resolved, new Date().toISOString()))) {
            notesChanged();
        }
    }

    async function deleteNote(id: string): Promise<void> {
        if (!manuscript) {
            return;
        }
        const note = notes.find((candidate) => candidate.id === id);
        const isAnnotation = Boolean(note?.selection);
        const quoteSnippet = note?.selection?.quote?.trim();
        const description = quoteSnippet
            ? `Delete annotation on "${quoteSnippet.slice(0, 40)}${quoteSnippet.length > 40 ? "…" : ""}"?`
            : "Delete this manuscript note?";

        const confirmed = await showConfirm({
            title: isAnnotation ? "Delete annotation" : "Delete note",
            description,
            confirmLabel: "Delete",
            destructive: true,
        });

        if (!confirmed) {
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
        if (!manuscript) {
            return;
        }
        const note = notes.find((candidate) => candidate.id === id);
        const selection = editor?.state.selection.main;

        if (!editor || !note || !selection || selection.empty) {
            showAlert("Select text in the editor first to reattach this annotation.", "Select text");
            return;
        }

        const attached = attachNote(
            manuscript,
            id,
            { from: selection.from, to: selection.to },
            new Date().toISOString(),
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
                selection: { anchor: range.from, head: range.to },
            });
            scrollPositionIntoView(editor, range.from, { y: "center" });
        } else if (note?.selection && editor) {
            const pos = Math.min(note.selection.from, editor.state.doc.length);
            editor.dispatch({
                selection: { anchor: pos },
            });
            scrollPositionIntoView(editor, pos, { y: "center" });
        }
    }

    function jumpToHeading(item: OutlineItem): void {
        if (!editor) {
            return;
        }

        editor.dispatch({
            selection: { anchor: item.from },
        });
        scrollPositionIntoView(editor, item.from, { y: "center" });
        editor.focus();
    }

    function notesChanged(): void {
        refreshNoteDisplay();
        scheduleRecovery();
    }

    function refreshNoteDisplay(): void {
        editor?.dispatch({ effects: refreshNotes.of(undefined) });
        requestAnimationFrame(updateNotePositions);
    }

    function remapNotes(
        oldState: EditorState,
        newState: EditorState,
        mapPosition: (position: number, association: -1 | 1) => number,
    ): void {
        if (!manuscript) {
            return;
        }
        const mappings: MappedAnchor[] = [];
        for (const note of notes) {
            if (note.kind !== "annotation") {
                continue;
            }
            const range = resolveTextSelector(note.selection, oldState.doc.toString());
            if (!range) {
                continue;
            }
            const from = mapPosition(range.from, 1);
            const to = Math.max(from, mapPosition(range.to, -1));
            mappings.push({ id: note.id, from, to });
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

    function noteRangeForState(
        note: WriterNote,
        state: EditorState,
    ): TextRange | undefined {
        if (!note.selection) {
            return undefined;
        }

        return resolveTextSelector(note.selection, state.doc.toString());
    }

    function buildNoteViews(): NoteView[] {
        return notes.map((note) => {
            if (!note.selection) {
                return {
                    note,
                    anchorLabel: "Manuscript note",
                    orphaned: false,
                    top: noteTops[note.id] ?? 0,
                };
            }

            const range = noteRange(note);
            const label = range
                ? draft
                      .slice(range.from, range.to)
                      .replace(/\s+/g, " ")
                      .trim()
                      .slice(0, 54)
                : note.selection.quote
                  ? `"${note.selection.quote.replace(/\s+/g, " ").trim().slice(0, 48)}"`
                  : "Unattached note";

            return {
                note,
                anchorLabel: label || "Empty paragraph",
                orphaned: !range,
                top: noteTops[note.id] ?? 0,
            };
        });
    }

    function updateNotePositions(): void {
        if (!editor || !notesOpen) {
            return;
        }

        const surface =
            editor.dom.closest("#writing-surface") ??
            editor.dom.closest(".writing-surface");

        if (!(surface instanceof HTMLElement)) {
            return;
        }

        const surfaceTop = surface.getBoundingClientRect().top;
        const searchOffset = searchOpen
            ? parseFloat(
                  getComputedStyle(surface).getPropertyValue(
                      "--search-panel-height",
                  ),
              ) || 84
            : 0;
        const asideTop = surfaceTop + searchOffset;
        const docLength = editor.state.doc.length;
        const ordered = notes
            .map((note) => {
                const range = noteRange(note);
                const pos = range
                    ? range.from
                    : note.selection
                      ? Math.min(note.selection.from, docLength)
                      : -1;
                return { note, range, pos };
            })
            .sort((left, right) => left.pos - right.pos);
        const next: Record<string, number> = {};
        let previousBottom = 0;

        for (const { note, pos } of ordered) {
            const coordinates =
                pos >= 0 ? editor.coordsAtPos(pos) : null;
            const anchorTop =
                pos === -1
                    ? 0
                    : Math.max(
                          0,
                          (coordinates?.top ?? asideTop) - asideTop,
                      );
            const top = Math.max(anchorTop, previousBottom);

            next[note.id] = top;
            previousBottom = top + 156;
        }

        noteTops = next;
    }

    function scheduleRecovery(): void {
        if (!editor || loadingProject) {
            return;
        }
        const selection = editor.state.selection.main;
        controller?.navigate({
            anchor: selection.anchor, head: selection.head, scrollTop: editor.scrollDOM.scrollTop,
            ...(activeNoteId !== undefined ? { activeNoteId } : {}), outlineOpen, notesOpen,
        });
    }

    async function writeGoodDiagnostics(
        view: EditorView,
    ): Promise<Diagnostic[]> {
        if (!reviewMode) {
            return [];
        }

        writeGoodRunner ??= (await import("write-good")).default;

        if (!reviewMode) {
            return [];
        }

        const text = view.state.doc.toString();
        const prose = maskMarkdownForProse(text);

        return writeGoodRunner(prose, { ...reviewChecks })
            .map((suggestion): Diagnostic | undefined => {
                let from = Math.max(0, suggestion.index);
                let to = Math.min(
                    text.length,
                    suggestion.index + suggestion.offset,
                );

                while (from < to && /\s/.test(prose.charAt(from))) {
                    from += 1;
                }

                while (to > from && /\s/.test(prose.charAt(to - 1))) {
                    to -= 1;
                }

                if (from >= to || !prose.slice(from, to).trim()) {
                    return undefined;
                }

                return {
                    from,
                    to,
                    severity: "info",
                    markClass: "cm-prose-diagnostic",
                    message: suggestion.reason,
                };
            })
            .filter((diagnostic): diagnostic is Diagnostic =>
                Boolean(diagnostic),
            );
    }

    function buildFocusDecorations(view: EditorView): DecorationSet {
        const scope = view.state.field(focusScopeField);

        if (scope === "all") {
            return Decoration.none;
        }

        const text = view.state.doc.toString();
        const paragraph = activeParagraphRange(
            text,
            view.state.selection.main.head,
        );
        const active: TextRange =
            scope === "paragraph"
                ? paragraph
                : activeSentenceRange(text, view.state.selection.main.head);
        const builder = new RangeSetBuilder<Decoration>();

        if (paragraph.from > 0) {
            builder.add(0, paragraph.from, dimText);
        }

        if (scope === "sentence" && active.from > paragraph.from) {
            builder.add(paragraph.from, active.from, contextText);
        }

        if (scope === "sentence" && active.to < paragraph.to) {
            builder.add(active.to, paragraph.to, contextText);
        }

        if (paragraph.to < text.length) {
            builder.add(paragraph.to, text.length, dimText);
        }

        return builder.finish();
    }

    const focusPlugin = ViewPlugin.fromClass(
        class {
            decorations: DecorationSet;

            constructor(view: EditorView) {
                this.decorations = buildFocusDecorations(view);
            }

            update(update: ViewUpdate): void {
                if (
                    update.docChanged ||
                    update.selectionSet ||
                    update.startState.field(focusScopeField) !==
                        update.state.field(focusScopeField)
                ) {
                    this.decorations = buildFocusDecorations(update.view);
                }
            }
        },
        {
            decorations: (plugin) => plugin.decorations,
        },
    );

    function buildSyntaxDecorations(view: EditorView): DecorationSet {
        if (!view.state.field(syntaxModeField)) {
            return Decoration.none;
        }

        if (!nlpParser) {
            return Decoration.none;
        }

        const prose = maskMarkdownForProse(view.state.doc.toString());
        const terms = nlpParser(prose)
            .terms()
            .json({
                offset: true,
                terms: { tags: true, offset: true },
            }) as CompromiseMatch[];
        const builder = new RangeSetBuilder<Decoration>();

        for (const match of terms) {
            for (const term of match.terms ?? []) {
                const part = syntaxOrder.find((tag) =>
                    term.tags?.includes(tag),
                );

                if (
                    !part ||
                    !syntaxParts[part] ||
                    !term.offset ||
                    term.offset.length === 0
                ) {
                    continue;
                }

                const from = term.offset.start;
                const to = from + term.offset.length;

                if (!prose.slice(from, to).trim()) {
                    continue;
                }

                builder.add(from, to, syntaxMarks[part]);
            }
        }

        return builder.finish();
    }

    const syntaxPlugin = ViewPlugin.fromClass(
        class {
            decorations: DecorationSet;

            constructor(view: EditorView) {
                this.decorations = buildSyntaxDecorations(view);
            }

            update(update: ViewUpdate): void {
                if (
                    update.docChanged ||
                    update.transactions.some((transaction) =>
                        transaction.effects.some((effect) =>
                            effect.is(setSyntaxMode),
                        ),
                    )
                ) {
                    this.decorations = buildSyntaxDecorations(update.view);
                }
            }
        },
        {
            decorations: (plugin) => plugin.decorations,
        },
    );

    function buildHeadingDecorations(view: EditorView): DecorationSet {
        const builder = new RangeSetBuilder<Decoration>();

        for (const { from, to } of view.visibleRanges) {
            syntaxTree(view.state).iterate({
                from,
                to,
                enter(node) {
                    if (/^ATXHeading[1-6]$/.test(node.name)) {
                        const line = view.state.doc.lineAt(node.from);
                        const match = /^(#{1,6})\s/.exec(line.text);
                        if (match) {
                            builder.add(
                                line.from,
                                line.from + match[0].length,
                                Decoration.mark({
                                    class: "cm-heading-mark",
                                    attributes: {
                                        style: `--heading-marker-width: ${match[0].length}ch;`,
                                    },
                                }),
                            );
                        }
                    }
                },
            });
        }

        return builder.finish();
    }

    const headingMarkPlugin = ViewPlugin.fromClass(
        class {
            decorations: DecorationSet;

            constructor(view: EditorView) {
                this.decorations = buildHeadingDecorations(view);
            }

            update(update: ViewUpdate): void {
                if (update.docChanged || update.viewportChanged) {
                    this.decorations = buildHeadingDecorations(update.view);
                }
            }
        },
        {
            decorations: (plugin) => plugin.decorations,
        },
    );

    function buildNoteDecorations(view: EditorView): DecorationSet {
        const builder = new RangeSetBuilder<Decoration>();
        const ranges = notes
            .filter((note) => !note.resolved)
            .map((note) => ({
                note,
                range: noteRangeForState(note, view.state),
            }))
            .filter(
                (
                    item,
                ): item is { note: WriterNote; range: TextRange } =>
                    Boolean(item.range),
            )
            .sort((left, right) => left.range.from - right.range.from);

        for (const { note, range } of ranges) {
            builder.add(
                range.from,
                range.to,
                Decoration.mark({
                    attributes: { "data-writer-note-id": note.id },
                    class:
                        note.id === activeNoteId
                            ? "cm-writer-note-anchor cm-writer-note-anchor-active"
                            : "cm-writer-note-anchor",
                }),
            );
        }

        return builder.finish();
    }

    const notePlugin = ViewPlugin.fromClass(
        class {
            decorations: DecorationSet;

            constructor(view: EditorView) {
                this.decorations = buildNoteDecorations(view);
            }

            update(update: ViewUpdate): void {
                if (
                    update.docChanged ||
                    update.transactions.some((transaction) =>
                        transaction.effects.some((effect) =>
                            effect.is(refreshNotes),
                        ),
                    )
                ) {
                    this.decorations = buildNoteDecorations(update.view);
                }
            }
        },
        {
            decorations: (plugin) => plugin.decorations,
            eventHandlers: {
                click: (event) => {
                    const target =
                        event.target instanceof Element
                            ? event.target.closest<HTMLElement>("[data-writer-note-id]")
                            : null;
                    const id = target?.dataset.writerNoteId;

                    if (id === undefined) {
                        return false;
                    }

                    activateNote(id);
                    return true;
                },
            },
        },
    );

    const notePositionPlugin = ViewPlugin.fromClass(
        class {
            update(update: ViewUpdate): void {
                if (
                    update.docChanged ||
                    update.viewportChanged ||
                    update.geometryChanged
                ) {
                    requestAnimationFrame(updateNotePositions);
                }
            }
        },
        {
            eventHandlers: {
                scroll: () => {
                    requestAnimationFrame(updateNotePositions);
                    return false;
                },
            },
        },
    );
</script>

<svelte:head>
	<title>{dirty ? '• ' : ''}{fileName && fileName !== DEFAULT_FILE_NAME ? manuscriptLabel(fileName) : 'draft'} - schrijver</title>
</svelte:head>

<svelte:window onkeydown={handleEscape} />

<a
	href="#writing-surface"
	class="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded focus:border focus:border-rule focus:bg-paper focus:px-3 focus:py-1.5 focus:font-sans focus:text-[0.78rem] focus:font-medium focus:text-accent-ink focus:shadow-md focus:outline-2 focus:outline-accent"
>
	Skip to writing surface
</a>

<main
	class="group grid grid-cols-[minmax(0,1fr)] h-screen min-h-screen grid-rows-[auto_minmax(0,1fr)_auto] overflow-hidden bg-page font-mono text-ink"
	data-focused={focusMode && focusScope !== "all"}
	style:--editor-zoom-factor={zoomLevel / 100}
>
    <div class="min-w-0">
    <WriterToolbar
        {actionBarOpen}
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
        onOpen={openProject}
        onOutlineOpenChange={setOutlineOpen}
        onPaste={handlePaste}
        onReaderModeToggle={() => (readerMode = !readerMode)}
        onRedo={handleRedo}
        onReviewCheckChange={setReviewCheckValue}
        onReviewModeChange={setReviewModeValue}
        onSave={saveProject}
        onSaveAs={saveAsProject}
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
        {readerMode}
        {reviewChecks}
        {reviewMode}
        {searchOpen}
        {syntaxMode}
        {syntaxParts}
        {typewriterMode}
    />

    <div class="grid min-h-14 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 border-b border-rule px-3 py-1 font-sans text-[0.75rem]" aria-label="Manuscript header">
        <span class="truncate text-muted" title={fileName}>{fileName}</span>
        <strong class={dirty ? "text-accent-ink" : "text-muted"} data-testid="save-status">{saveStatus}</strong>
        <span class="col-span-2 min-h-4 text-muted" role="status">{actionStatus || "\u00a0"}</span>
    </div>
    {#if actionProblem || recoveryProblem}
        <aside class="border-b border-rule bg-paper px-3 py-2 font-sans text-[0.78rem] text-ink" aria-label="Save and recovery notices">
            {#if actionProblem}<p>{actionProblem}</p><button class="underline" onclick={saveProject}>Retry Save</button> · <button class="underline" onclick={saveAsProject}>Save As</button> · <button class="underline" onclick={openProject}>Try Open</button>{/if}
            {#if recoveryProblem}
                <p>{recoveryProblem}</p>
                {#if writer?.recovery.observed?.kind === "readable"}
                    <button class="underline" onclick={() => void controller?.restoreRecovery()}>Restore other copy</button> ·
                {/if}
                {#if writer?.recovery.observed?.kind === "unreadable"}
                    <button class="underline" onclick={() => controller?.discardUnreadable()}>Discard unreadable recovery</button>
                {:else}
                    <button class="underline" onclick={() => controller?.keepThisTab()}>Keep this tab</button>
                {/if}
                · <button class="underline" onclick={() => controller?.flushRecovery()}>Retry recovery</button>
            {/if}
        </aside>
    {/if}
    </div>
    <section id="writing-surface" class="relative min-h-0 flex-1 overflow-hidden p-0" aria-label="Writing surface">
        <WriterPanels
            editingSessionId={writer?.work.sessionId}
            {activeNoteId}
            {autofocusNoteId}
            {guideOpen}
            {noteViews}
            {notesOpen}
            onActivateNote={focusNote}
            onAddNote={addDocumentNote}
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
            {searchOpen}
        />
        {#if readerMode}
            <div
                class={[
                    "h-full min-h-0 overflow-y-auto transition-[padding] duration-150",
                    outlineOpen && "lg:pl-rail",
                    notesOpen && "lg:pr-rail",
                ]}
                data-reader-mode="true"
                {@attach attachReaderNav}
            >
                <article
                    class="prose font-serif max-w-[70ch] mx-auto px-(--editor-inline-space) py-(--editor-block-space) leading-relaxed"
                    style:font-size="calc(1.2rem * var(--editor-zoom-factor, 1))"
                >
                    {@html renderedHtml}
                </article>
            </div>
        {/if}
        {#if readerMode && footnotePopover}
            <div
                class={[
                    "fixed z-50 w-[min(22rem,calc(100vw-2rem))] rounded-md border border-rule bg-paper/98 px-3 py-2.5 font-serif text-[0.85rem] leading-relaxed text-ink shadow-[0_10px_28px_rgba(0,0,0,0.08),0_2px_6px_rgba(0,0,0,0.03)] backdrop-blur-md transition-opacity duration-150",
                    footnotePopover.placement === "top"
                        ? "-translate-x-1/2 -translate-y-full"
                        : "-translate-x-1/2",
                ]}
                style:left="{footnotePopover.x}px"
                style:top="{footnotePopover.y}px"
                role="tooltip"
                onpointerenter={() => {
                    if (footnoteHideTimer) {
                        clearTimeout(footnoteHideTimer);
                        footnoteHideTimer = undefined;
                    }
                }}
                onpointerleave={() => {
                    footnotePopover = null;
                }}
            >
                <div class="prose prose-sm font-serif max-h-48 overflow-y-auto overscroll-contain text-[0.85rem] [&_p]:my-1.5 [&_p:first-child]:mt-0 [&_p:last-child]:mb-0">
                    {@html footnotePopover.html}
                </div>
            </div>
        {/if}
        <div
            class={[
                "h-full min-h-0",
                searchOpen && "[&_.cm-scroller]:scroll-pt-[calc(var(--search-panel-height)+1rem)]",
                outlineOpen && "lg:[&_.cm-scroller]:pl-rail",
                notesOpen && "lg:[&_.cm-scroller]:pr-rail",
                readerMode && "hidden",
            ]}
            {@attach attachEditor}
        ></div>
    </section>

    <WriterActionDialog pending={pendingDialog} onAnswer={(id, answer) => { dialogs?.answer(id, answer); }} onClose={() => { if (!readerMode) { editor?.focus(); } }} />

    <Dialog.Root
        open={confirmModal !== null}
        onOpenChange={(open) => {
            if (!open) {
                handleConfirmResult(false);
            }
        }}
    >
        {#if confirmModal}
            <Dialog.Portal>
                <Dialog.Overlay class="fixed inset-0 z-50 bg-ink/20 backdrop-blur-xs" />
                <Dialog.Content
                    class="fixed top-1/2 left-1/2 z-51 w-[min(28rem,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 rounded-md border border-rule bg-paper p-6 font-sans text-ink shadow-[0_16px_40px_rgba(0,0,0,0.08)] outline-none"
                >
                    <header class="flex items-start justify-between gap-s">
                        <div>
                            <Dialog.Title class="text-[1.1rem] font-bold text-pretty">
                                {confirmModal.title}
                            </Dialog.Title>
                            <Dialog.Description class="mt-2 text-[0.82rem] leading-relaxed text-muted">
                                {confirmModal.description}
                            </Dialog.Description>
                        </div>
                    </header>
                    <div class="mt-6 flex items-center justify-end gap-2">
                        <button
                            class="cursor-pointer rounded border border-rule bg-paper px-3 py-1.5 text-[0.78rem] font-medium text-muted hover:border-accent hover:text-accent-ink focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-1 transition-colors"
                            type="button"
                            onclick={() => handleConfirmResult(false)}
                        >
                            Cancel
                        </button>
                        <button
                            class={[
                                "cursor-pointer rounded px-3.5 py-1.5 text-[0.78rem] font-medium text-paper transition-colors focus-visible:outline-2 focus-visible:outline-offset-1",
                                confirmModal.destructive
                                    ? "border border-mark bg-mark hover:opacity-90 focus-visible:outline-mark"
                                    : "border border-accent bg-accent hover:bg-accent-ink focus-visible:outline-accent",
                            ]}
                            type="button"
                            onclick={() => handleConfirmResult(true)}
                        >
                            {confirmModal.confirmLabel ?? "Confirm"}
                        </button>
                    </div>
                </Dialog.Content>
            </Dialog.Portal>
        {/if}
    </Dialog.Root>

    <Dialog.Root
        open={alertModal !== null}
        onOpenChange={(open) => {
            if (!open) {
                handleAlertClose();
            }
        }}
    >
        {#if alertModal}
            <Dialog.Portal>
                <Dialog.Overlay class="fixed inset-0 z-50 bg-ink/20 backdrop-blur-xs" />
                <Dialog.Content
                    class="fixed top-1/2 left-1/2 z-51 w-[min(28rem,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 rounded-md border border-rule bg-paper p-6 font-sans text-ink shadow-[0_16px_40px_rgba(0,0,0,0.08)] outline-none"
                >
                    <header class="flex items-start justify-between gap-s">
                        <div>
                            <Dialog.Title class="text-[1.1rem] font-bold text-pretty">
                                {alertModal.title}
                            </Dialog.Title>
                            <Dialog.Description class="mt-2 text-[0.82rem] leading-relaxed text-muted">
                                {alertModal.description}
                            </Dialog.Description>
                        </div>
                    </header>
                    <div class="mt-6 flex items-center justify-end">
                        <button
                            class="cursor-pointer rounded border border-accent bg-accent px-3.5 py-1.5 text-[0.78rem] font-medium text-paper hover:bg-accent-ink focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-1 transition-colors"
                            type="button"
                            onclick={handleAlertClose}
                        >
                            OK
                        </button>
                    </div>
                </Dialog.Content>
            </Dialog.Portal>
        {/if}
    </Dialog.Root>

    {#if actionBarOpen}
        <WriterStatus
            disabled={readerMode}
            {documentStats}
            {selectionStats}
            onAddAnnotation={addAnnotation}
            onToggleFormat={(open, close) => editor && toggleInlineFormat(editor, open, close)}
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
        aria-label="Open file"
        class="sr-only"
        multiple
        type="file"
        onchange={openFallbackFiles}
        oncancel={cancelFallbackOpen}
    />
</main>
