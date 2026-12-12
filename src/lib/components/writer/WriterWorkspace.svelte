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
    import { ensureSyntaxTree, syntaxHighlighting, syntaxTree } from "@codemirror/language";
    import { setDiagnostics } from "@codemirror/lint";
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
        resolveSentenceSegmentation,
        renderMarkdown,
        type DocumentStats,
        type SelectionStats,
        type TextRange,
    } from "#lib/writing.js";
    import {
        outlineItems,
        sidecarName,
        type OutlineItem,
    } from "#lib/writer-document.js";
    import { Dialog } from "bits-ui";
    import { createHotkey, createHotkeys } from "@tanstack/svelte-hotkeys";
    import { tick, untrack } from "svelte";
    import WriterActionDialog from "./WriterActionDialog.svelte";
    import WriterButton from "./WriterButton.svelte";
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
        fileActionNames,
        markdownFormattingKeymap,
        clearFormatting,
        deleteSelection,
        insertCodeBlock,
        insertFootnote,
        insertLink,
        insertParagraphBreak,
        paragraphNavigationKeymap,
        quotePassage,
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
        ToolStatus,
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
        resolveTextSelector,
        type Manuscript,
        type ManuscriptError,
        type WriterNote,
        type MappedAnchor,
        type RecoveryContext,
    } from "#lib/writer-manuscript.js";

    import { analyzeStyle, analyzeSyntax } from "./writer-editor-tools";
    import { clipboardPlanIsCurrent, type ClipboardContext } from "./writer-clipboard";
    import { planHemingwayTransaction, resolvedAnnotationPassages, projectNoteAnchor, projectFocusRanges } from "#lib/writer-editor-rules.js";

    import { createWriterPreferences, DEFAULT_ZOOM } from "./writer-preferences";
    import { focusRing, raisedFloat } from "./writer-styles";

    const sentenceSegmentation = resolveSentenceSegmentation();
    const RECOVERY_KEY = "schrijver:recovery:v1";
    const DEFAULT_FILE_NAME = "Untitled";
    const ZOOM_STEP = 10;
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
        const changes: { from: number; to: number; insertedLength: number }[] = [];
        transaction.changes.iterChanges((from, to, fromB, toB) => {
            changes.push({ from, to, insertedLength: toB - fromB });
        });
        const plan = planHemingwayTransaction({
            enabled: true, disabling: false,
            event: transaction.isUserEvent("undo") ? "undo" : transaction.isUserEvent("redo") ? "redo" : transaction.isUserEvent("input.type.compose") ? "composition" : "other",
            documentEnd: transaction.startState.doc.length,
            newDocumentEnd: transaction.newDoc.length,
            changes,
            selectionSet: transaction.selection !== undefined,
            selection: transaction.newSelection.ranges.map(({ anchor, head }) => ({ anchor, head })),
        });
        if (plan.kind === "reset") {
            return { selection: { anchor: plan.anchor } };
        }
        return plan.kind === "accept-at-end" ? [transaction, { selection: { anchor: plan.anchor }, sequential: true }] : transaction;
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
    const refreshNotes = StateEffect.define<void>();


    let editor: EditorView | undefined;
    let controller: WriterController | undefined;
    let dialogs: WriterDialogBridge | undefined;
    let writer = $state.raw<WriterView | null>(null);
    // Folder access, fixed per session: read from the browser's capabilities on attach.
    let pickerAvailable = $state(false);
    const fileActions = $derived(fileActionNames(pickerAvailable));
    const manuscript = $derived(writer?.work.manuscript);
    const editingSession = $derived(writer?.work.sessionId);
    const draft = $derived(manuscript?.text ?? "");
    const displayName = $derived(
        (writer?.fileName ?? DEFAULT_FILE_NAME).replace(/\.(?:md|markdown|txt)$/i, "") || DEFAULT_FILE_NAME
    );
    const dirty = $derived(writer?.dirty ?? false);
    let pendingDialogs = $state.raw<readonly PendingWriterDialog[]>([]);
    const pendingDialog = $derived(pendingDialogs[0]);
    let newerSnapshotEdits = $state(false);
    const newerEdits = $derived(Boolean(writer && dirty && (
        newerSnapshotEdits ||
        writer.work.baseline?.kind === "saved"
    )));
    const saveStatus = $derived(newerEdits ? "Newer edits are unsaved" : dirty ? "Unsaved" : "");
    const actionStatus = $derived(writer?.action.kind === "saving" ? "Saving snapshot…" :
        writer?.outcome?.kind === "downloads-requested" ? "Downloads requested · work remains unsaved" :
        writer && writer.action.kind !== "idle" ? "File action in progress…" :
        writer?.work.recoveredFrom && dirty && !writer.work.location ? `Recovered work · ${pickerAvailable ? "save to files" : "download"} when ready` : "");
    const actionLabel = $derived(writer?.action.kind === "saving" ? "Saving…" :
        writer?.outcome?.kind === "downloads-requested" ? "Downloads requested" :
        writer && writer.action.kind !== "idle" ? "Working…" : actionStatus ? "Recovered work" : "");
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
        `Recovery unavailable. ${writer.recovery.issue?.message ?? "Storage could not be accessed."} Editing and ${pickerAvailable ? "file saving" : "downloads"} remain available.` :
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
    let syntaxStatus = $state.raw<ToolStatus>({ kind: "off" });
    let styleStatus = $state.raw<ToolStatus>({ kind: "off" });
    let syntaxRanges: Awaited<ReturnType<typeof analyzeSyntax>> = [];
    let syntaxText = "";
    let syntaxRequest = 0;
    let styleRequest = 0;
    let syntaxTimer: ReturnType<typeof setTimeout> | undefined;
    let styleTimer: ReturnType<typeof setTimeout> | undefined;
    let clipboardRequest = 0;
    let clipboardFocusFrame: number | undefined;
    let clipboardStatus = $state("");
    let fallbackInput: HTMLInputElement | undefined;
    let pendingOpenId: string | undefined;
    let actionBarOpen = $state(true);
    let zoomLevel = $state(DEFAULT_ZOOM);
    let preferences: ReturnType<typeof createWriterPreferences> | undefined;
    let metadata: Pick<ReturnType<typeof createWriterBrowser>, "id" | "now"> | undefined;
    let loadingProject = false;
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
    let confirmModal = $state<ConfirmModalState | null>(null);
    let confirmResolver: ((value: boolean) => void) | null = null;
    let alertModal = $state<AlertModalState | null>(null);

    function showConfirm(options: ConfirmModalState): Promise<boolean> {
        if (!controller) { return Promise.resolve(false); }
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

    function showAlert(description: string, title = "Notice"): void {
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

    function clipboardContext(view: EditorView, operation: "cut" | "copy" | "paste"): ClipboardContext | undefined {
        const work = controller?.getView().work;
        if (!work) { return undefined; }
        return {
            session: work.sessionId, revision: work.revision,
            selection: view.state.selection.ranges.map(({ anchor, head }) => ({ anchor, head })),
            mainIndex: view.state.selection.mainIndex,
            editable: operation === "copy" || !readerMode && !view.state.readOnly && view.state.facet(EditorView.editable) &&
                (!hemingwayMode || (operation === "paste" && view.state.selection.main.empty && view.state.selection.main.head === view.state.doc.length)),
        };
    }

    async function explicitClipboard(operation: "cut" | "copy" | "paste"): Promise<void> {
        const target = editor;
        const owner = controller;
        if (!target || !owner) { return; }
        const captured = clipboardContext(target, operation);
        const selection = target.state.selection.main;
        if (!captured || (operation !== "paste" && selection.empty)) { return; }
        if (!captured.editable && operation !== "copy") {
            clipboardStatus = `${operation === "cut" ? "Cut" : "Paste"} unavailable while editing is restricted.`;
            return;
        }
        const request = ++clipboardRequest;
        if (clipboardFocusFrame !== undefined) { cancelAnimationFrame(clipboardFocusFrame); clipboardFocusFrame = undefined; }
        clipboardStatus = operation === "paste" ? "Reading clipboard…" : "Copying…";
        const selected = target.state.sliceDoc(selection.from, selection.to);
        let copied = false;
        const result = await owner.runEditorTask(async () => {
            const clipboard = navigator.clipboard;
            if (!clipboard || (operation === "paste" ? typeof clipboard.readText !== "function" : typeof clipboard.writeText !== "function")) {
                throw new Error("Clipboard access is unavailable.");
            }
            if (operation === "paste") { return clipboard.readText(); }
            await clipboard.writeText(selected);
            copied = true;
            return "";
        });
        if (request !== clipboardRequest || editor !== target || controller !== owner) { return; }
        const current = clipboardContext(target, operation);
        const applicable = current && clipboardPlanIsCurrent(captured, current);
        if (result.kind === "closed") { return; }
        if (result.kind === "stale" || !applicable) {
            clipboardStatus = copied
                ? operation === "cut" ? "Copied; deletion cancelled because the editing context changed." : "Copied captured text; the editing context changed."
                : "Clipboard action cancelled because the editing context changed.";
            return;
        }
        if (result.kind === "failed") {
            clipboardStatus = `${operation === "paste" ? "Paste" : operation === "cut" ? "Cut" : "Copy"} failed: ${result.issue.message}`;
            return;
        }
        if (operation === "paste" && !result.value) {
            clipboardStatus = "Clipboard is empty.";
            return;
        }
        if (operation !== "copy") {
            const insert = operation === "paste" ? result.value : "";
            target.dispatch({
                changes: { from: selection.from, to: selection.to, insert },
                selection: EditorSelection.cursor(selection.from + insert.length),
                scrollIntoView: true,
                userEvent: operation === "paste" ? "input.paste" : "delete.cut",
            });
        }
        clipboardStatus = operation === "cut" ? "Cut." : operation === "paste" ? "Pasted." : "Copied.";
        const focusContext = clipboardContext(target, operation);
        // Let the originating menu close before restoring focus, then recheck interest.
        await tick();
        if (readerMode || request !== clipboardRequest || editor !== target || controller !== owner) { return; }
        clipboardFocusFrame = requestAnimationFrame(() => {
            clipboardFocusFrame = undefined;
            const liveContext = editor === target && controller === owner ? clipboardContext(target, operation) : undefined;
            if (!readerMode && request === clipboardRequest && focusContext && liveContext && clipboardPlanIsCurrent(focusContext, liveContext)) { target.focus(); }
        });
    }
    function handleCut(): Promise<void> { return explicitClipboard("cut"); }
    function handleCopy(): Promise<void> { return explicitClipboard("copy"); }
    function handlePaste(): Promise<void> { return explicitClipboard("paste"); }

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
        const session = editingSession;
        let activeTrigger: HTMLElement | null = null;
        const highlights = new Map<ReturnType<typeof setTimeout>, HTMLElement>();
        const clearHighlights = () => {
            for (const [timer, target] of highlights) {
                clearTimeout(timer);
                target.classList.remove("footnote-target-highlight");
            }
            highlights.clear();
        };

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
            const targetElement = node.querySelector<HTMLElement>(`#${CSS.escape(id)}`);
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
            if (editingSession !== session) { return; }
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
            const targetElement = node.querySelector<HTMLElement>(`#${CSS.escape(id)}`);
            if (targetElement) {
                targetElement.scrollIntoView({
                    behavior: "smooth",
                    block: "nearest",
                });
                targetElement.classList.add("footnote-target-highlight");
                const clearHighlight = () => {
                    highlights.delete(timer);
                    targetElement.classList.remove("footnote-target-highlight");
                };
                const timer = setTimeout(clearHighlight, 600);
                highlights.set(timer, targetElement);
            }
        };

        node.addEventListener("pointerover", onPointerOver);
        node.addEventListener("pointerout", onPointerOut);
        node.addEventListener("scroll", onScroll, { passive: true });
        node.addEventListener("click", onClick);

        return () => {
            clearHideTimer();
            clearHighlights();
            footnotePopover = null;
            node.removeEventListener("pointerover", onPointerOver);
            node.removeEventListener("pointerout", onPointerOut);
            node.removeEventListener("scroll", onScroll);
            node.removeEventListener("click", onClick);
        };
    };
    const documentStats = $derived(calculateDocumentStats(draft, sentenceSegmentation));
    const selectionStats = $derived(
        hasTextSelection && selectedText ? calculateSelectionStats(selectedText, sentenceSegmentation) : undefined,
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
                            scheduleNotePositions();
                        }

                        if (update.docChanged) {
                            if (!loadingProject) {
                                remapNotes(update.startState, update.state, (position, association) =>
                                    update.changes.mapPos(position, association),
                                );
                            }
                            outline = readOutline(update.state);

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

                        if (
                            !loadingProject &&
                            update.docChanged &&
                            update.state.field(typewriterModeField) &&
                            update.state.selection.main.head > update.startState.doc.length
                        ) {
                            // CodeMirror clips transaction scroll targets to the previous document length.
                            update.view.dispatch({
                                effects: EditorView.scrollIntoView(update.state.selection.main.head, { y: "center" }),
                            });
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
                        ...markdownFormattingKeymap,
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

    function readOutline(state: EditorState): OutlineItem[] {
        return outlineItems(state.doc.toString(), ensureSyntaxTree(state, state.doc.length, 5000) ?? syntaxTree(state));
    }

    function refreshEditorState(): void {
        if (!editor) {
            return;
        }
        outline = readOutline(editor.state);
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
        let analysisRevision = -1;
        const lateIssues: PersistenceIssue[] = [];
        const reportIssue = (issue: PersistenceIssue): void => {
            lateIssues.push(issue);
            console.error("Writer workspace cleanup issue", issue);
        };
        preferences = createWriterPreferences(() => window.localStorage);
        const initialPreferences = preferences.read();
        actionBarOpen = initialPreferences.actionBarOpen;
        zoomLevel = initialPreferences.zoom;
        const browser = createWriterBrowser(window, document, RECOVERY_KEY);
        metadata = browser;
        pickerAvailable = browser.files.pickerAvailable;
        const work = prepareWork(createManuscript(browser.id()), browser.id(), 0, { kind: "new" });
        if (Result.isFailure(work)) {
            throw new Error(work.failure.message);
        }
        dialogs = createWriterDialogs();
        const owner = createWriterController({ work: work.success, fileName: DEFAULT_FILE_NAME }, {
            ...browser, dialogs, lateIssue: reportIssue,
        });
        controller = owner;
        const stopDialogs = dialogs.subscribe((requests) => { pendingDialogs = requests; });
        const stopView = owner.subscribe((view) => {
            writer = view;
            if (editor && analysisRevision !== view.work.revision) {
                analysisRevision = view.work.revision;
                scheduleAnalysis("syntax", 900);
                scheduleAnalysis("style", 900);
            }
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
            invalidateEditorWork();
            cancelEditorFrames();
            cancelNoteConfirmation();
            alertModal = null;
            footnotePopover = null;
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
            scheduleAnalysis("syntax");
            scheduleAnalysis("style");
            if (!readerMode) { editor.focus(); }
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
            editor = new EditorView({ parent: editorElement, state: createEditorState(view.work.manuscript.text, view.navigation) });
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
                scroller.style.containerType = "normal";
                void scroller.offsetWidth;
                scroller.style.removeProperty("container-type");
            });
            editor.focus();
            scheduleAnalysis("syntax");
            scheduleAnalysis("style");
        };
        if (owner.getView().recovery.observed?.kind === "readable") {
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
            void owner.dispose().then((result) => { result.issues.forEach(reportIssue); }, (error: unknown) => {
                reportIssue({ kind: "defect", reason: "io", message: String(error) });
            });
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
                hotkey: APP_SHORTCUTS.notes,
                // Like the Notes toggle, which reader mode disables.
                callback: () => {
                    if (!readerMode) { setNotesOpen(!notesOpen); }
                },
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

    // Let menus and dialogs consume Escape on the document before the workspace.
    createHotkey("Escape", handleEscape, () => ({
        target: window,
        enabled: readerMode || searchOpen,
        ignoreInputs: false,
        preventDefault: false,
        stopPropagation: false,
    }));

    async function handleEscape(event: KeyboardEvent): Promise<void> {
        if (event.defaultPrevented) {
            return;
        }

        if (readerMode) {
            event.preventDefault();
            const target = editor;
            const session = writer?.work.sessionId;
            readerMode = false;
            await tick();
            if (editor === target && writer?.work.sessionId === session) { target?.focus(); }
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
        if (scrollFrame !== undefined) { cancelAnimationFrame(scrollFrame); scrollFrame = undefined; }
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

    function setSyntaxModeValue(nextSyntaxMode: boolean): void {
        syntaxMode = nextSyntaxMode;
        scheduleAnalysis("syntax", 0, true);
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
        scheduleAnalysis("style", 0, true);
        scheduleRecovery();
        editor?.focus();
    }

    function setSyntaxPartValue(part: PartOfSpeech, checked: boolean): void {
        if (!syntaxMode || syntaxParts[part] === checked) { return; }
        syntaxParts[part] = checked;
        scheduleAnalysis("syntax", 0, true);
        editor?.focus();
    }

    function setReviewCheckValue(check: ReviewCheck, checked: boolean): void {
        if (!reviewMode || reviewChecks[check] === checked) { return; }
        reviewChecks[check] = checked;
        scheduleAnalysis("style", 0, true);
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

    function addNote(forceDocument = false): void {
        if (!editor || !manuscript || !metadata) {
            return;
        }

        const selection = editor.state.selection.main;
        const hasSelection = forceDocument !== true && !selection.empty;
        const id = metadata.id();
        const added = addManuscriptNote(manuscript, {
            id,
            now: metadata.now(),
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
        if (!note || !owner || session === undefined) { return; }
        const isAnnotation = Boolean(note?.selection);
        const passage = quotePassage(note?.selection?.quote ?? "");
        const description = passage
            ? `Delete annotation on ${passage}?`
            : "Delete this manuscript note?";

        const confirmed = await showConfirm({
            title: isAnnotation ? "Delete annotation" : "Delete manuscript note",
            description,
            confirmLabel: "Delete",
            destructive: true,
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
            showAlert("Select text in the editor first to reattach this annotation.", "Select text");
            return;
        }

        const attached = attachNote(
            manuscript,
            id,
            { from: selection.from, to: selection.to },
            metadata.now(),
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
        scheduleNotePositions();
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
            const { anchorLabel, orphaned, range } = projectNoteAnchor(note, draft);
            const label = note.kind !== "annotation" ? anchorLabel :
                range ? quotePassage(draft.slice(range.from, range.to)) || "Empty paragraph" :
                "Passage not found";
            const passage = quotePassage(note.selection?.quote ?? "") || "Passage not found";
            return { note, label, passage, orphaned, top: noteTops[note.id] ?? 0 };
        });
    }

    function cancelEditorFrames(): void {
        if (initialFrame !== undefined) { cancelAnimationFrame(initialFrame); initialFrame = undefined; }
        if (noteRefreshFrame !== undefined) { cancelAnimationFrame(noteRefreshFrame); noteRefreshFrame = undefined; }
        if (notePositionFrame !== undefined) { cancelAnimationFrame(notePositionFrame); notePositionFrame = undefined; }
        if (scrollFrame !== undefined) { cancelAnimationFrame(scrollFrame); scrollFrame = undefined; }
    }

    function scheduleNotePositions(): void {
        if (!editor || notePositionFrame !== undefined) { return; }
        notePositionFrame = requestAnimationFrame(() => {
            notePositionFrame = undefined;
            updateNotePositions();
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

        const list = surface.querySelector<HTMLElement>("[data-note-list]");
        const rail = list?.closest<HTMLElement>('[data-rail="notes"]');

        if (!list || !rail) {
            return;
        }

        // Cards are placed in the card list. The rail's top eases while Find opens or
        // closes, so take the list's settled top: the surface's top, the search panel's
        // measured box, and the list's unscrolled offset inside the rail.
        const searchPanel = searchOpen
            ? editor.dom.querySelector(".cm-panels-top")
            : null;
        const searchOffset = searchPanel?.getBoundingClientRect().height ?? 0;
        const listOffset =
            list.getBoundingClientRect().top -
            rail.getBoundingClientRect().top +
            rail.scrollTop;
        const listTop =
            surface.getBoundingClientRect().top + searchOffset + listOffset;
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
                          (coordinates?.top ?? listTop) - listTop,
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

    function invalidateEditorWork(): void {
        ++clipboardRequest;
        if (clipboardFocusFrame !== undefined) { cancelAnimationFrame(clipboardFocusFrame); clipboardFocusFrame = undefined; }
        clipboardStatus = "";
        ++syntaxRequest;
        ++styleRequest;
        clearTimeout(syntaxTimer);
        clearTimeout(styleTimer);
        syntaxRanges = [];
        syntaxStatus = { kind: "off" };
        styleStatus = { kind: "off" };
    }

    // Keystrokes only invalidate/schedule. The runtime starts work after the quiet period.
    function scheduleAnalysis(tool: "syntax" | "style", delay = 0, retry = false): void {
        const syntax = tool === "syntax";
        const enabled = syntax ? syntaxMode : reviewMode;
        const previous = syntax ? syntaxStatus : styleStatus;
        if ((!enabled && previous.kind === "off") || (enabled && previous.kind === "failed" && !retry)) { return; }
        const request = syntax ? ++syntaxRequest : ++styleRequest;
        clearTimeout(syntax ? syntaxTimer : styleTimer);
        const status: ToolStatus = { kind: enabled ? "loading" : "off" };
        if (syntax) { syntaxStatus = status; syntaxRanges = []; }
        else { styleStatus = status; }
        const target = editor;
        const owner = controller;
        if (!target || !owner) { return; }
        const isCurrent = (): boolean => editor === target && controller === owner && request === (syntax ? syntaxRequest : styleRequest);
        // Controller publication can happen inside CodeMirror's update listener.
        queueMicrotask(() => {
            if (!isCurrent()) { return; }
            target.dispatch(syntax ? { effects: setSyntaxMode.of(syntaxMode) } : setDiagnostics(target.state, []));
        });
        if (status.kind !== "loading") { return; }
        const runAnalysis = async (canRetry = true): Promise<void> => {
            if (!isCurrent()) { return; }
            const text = target.state.doc.toString();
            const parts = { ...syntaxParts };
            const checks = { ...reviewChecks };
            const result = await owner.runEditorTask(async () => syntax
                ? { tool: "syntax" as const, ranges: await analyzeSyntax(text, parts) }
                : { tool: "style" as const, ranges: await analyzeStyle(text, checks) });
            if (!isCurrent() || result.kind === "closed" || result.kind === "stale") { return; }
            if (result.kind === "failed") {
                if (canRetry) {
                    const retryTimer = setTimeout(() => void runAnalysis(false), 300);
                    if (syntax) { syntaxTimer = retryTimer; } else { styleTimer = retryTimer; }
                    return;
                }
                const failed: ToolStatus = { kind: "failed", message: result.issue.message };
                if (syntax) { syntaxStatus = failed; } else { styleStatus = failed; }
                return;
            }
            if (result.value.tool === "syntax") {
                syntaxRanges = result.value.ranges;
                syntaxText = text;
                syntaxStatus = { kind: "ready" };
                target.dispatch({ effects: setSyntaxMode.of(syntaxMode) });
            } else {
                styleStatus = { kind: "ready" };
                target.dispatch(setDiagnostics(target.state, result.value.ranges));
            }
        };
        const timer = setTimeout(() => void runAnalysis(), delay);
        if (syntax) { syntaxTimer = timer; } else { styleTimer = timer; }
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
                : activeSentenceRange(text, view.state.selection.main.head, sentenceSegmentation);
        const builder = new RangeSetBuilder<Decoration>();

        for (const range of projectFocusRanges(text.length, paragraph, active, scope)) {
            builder.add(range.from, range.to, range.kind === "dim" ? dimText : contextText);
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
        if (!view.state.field(syntaxModeField) || syntaxStatus.kind !== "ready" || syntaxText !== view.state.doc.toString()) {
            return Decoration.none;
        }
        const builder = new RangeSetBuilder<Decoration>();
        for (const range of syntaxRanges) {
            builder.add(range.from, range.to, syntaxMarks[range.part]);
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
                    scheduleNotePositions();
                }
            }
        },
        {
            eventHandlers: {
                scroll: () => {
                    scheduleNotePositions();
                    return false;
                },
            },
        },
    );
</script>

<svelte:head>
	<title>{dirty ? '• ' : ''}{displayName} | schrijver</title>
</svelte:head>

<a
	href="#writing-surface"
	class="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-control focus:border focus:border-rule focus:bg-paper focus:px-3 focus:py-1.5 focus:font-sans focus:text-step--1 focus:font-medium focus:text-accent-ink focus:shadow-floating {focusRing}"
>
	Skip to writing surface
</a>

<main
	class="group grid grid-cols-[minmax(0,1fr)] h-screen min-h-screen grid-rows-[auto_minmax(0,1fr)_auto] overflow-hidden bg-page font-mono text-ink"
	data-focused={focusMode && focusScope !== "all"}
	style:--editor-zoom-factor={zoomLevel / 100}
>
    <div class="min-w-0">
    <div class="flex h-6 min-w-0 items-center justify-center border-b border-rule px-bar-inset font-sans text-step--1 font-normal text-muted" aria-label="Manuscript header">
        <div class="flex min-w-0 max-w-full items-center gap-2">
            <span class="min-w-0 truncate" title={displayName}>{displayName}</span>
            {#if saveStatus}<span aria-hidden="true">·</span>{/if}
            <span class={saveStatus ? "shrink-0 text-ink" : "sr-only"} data-testid="save-status" role="status" aria-live="polite">{saveStatus}</span>
            {#if actionLabel}<span aria-hidden="true">·</span>{/if}
            <span class={actionLabel ? "shrink-0" : "sr-only"} aria-live="polite" title={actionStatus || undefined}><span aria-hidden="true">{actionLabel}</span><span id="writer-file-status" aria-label="File status" class="sr-only">{actionStatus}</span></span>
        </div>
    </div>
    <WriterToolbar
        {actionBarOpen}
        {actionStatus}
        {clipboardStatus}
        {syntaxStatus}
        {styleStatus}
        onRetrySyntax={() => scheduleAnalysis("syntax", 0, true)}
        onRetryStyle={() => scheduleAnalysis("style", 0, true)}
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
        {pickerAvailable}
        {readerMode}
        {reviewChecks}
        {reviewMode}
        {searchOpen}
        {syntaxMode}
        {syntaxParts}
        {typewriterMode}
    />

    {#if actionProblem || recoveryProblem}
        <aside class="border-b border-rule bg-page px-bar-inset py-2 font-sans text-step--1 text-ink" aria-label="Save and recovery notices">
            {#if actionProblem}<p>{actionProblem}</p><button class="underline" onclick={saveProject}>{fileActions.save}</button>{#if fileActions.saveAs} · <button class="underline" onclick={saveAsProject}>{fileActions.saveAs}</button>{/if} · <button class="underline" onclick={openProject}>{fileActions.open}</button>{/if}
            {#if recoveryProblem}
                <p>{recoveryProblem}</p>
                {#if writer?.recovery.observed?.kind === "readable"}
                    <button class="underline" onclick={() => void controller?.restoreRecovery()}>Restore other recovery copy</button> ·
                {/if}
                {#if writer?.recovery.observed?.kind === "unreadable"}
                    <button class="underline" onclick={() => controller?.discardUnreadable()}>Discard unreadable recovery copy</button>
                {:else}
                    <button class="underline" onclick={() => controller?.keepThisTab()}>Keep this tab’s work</button>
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
            {pickerAvailable}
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
                    "fixed z-50 w-[min(22rem,calc(100vw-2rem))] px-xs py-2xs font-serif text-step-0 leading-relaxed text-ink transition-opacity duration-150",
                    raisedFloat,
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
                <div class="prose prose-sm font-serif max-h-48 overflow-y-auto overscroll-contain text-step-0 [&_p]:my-1.5 [&_p:first-child]:mt-0 [&_p:last-child]:mb-0">
                    {@html footnotePopover.html}
                </div>
            </div>
        {/if}
        <div
            class={[
                "h-full min-h-0",
                outlineOpen && "lg:[&_.cm-scroller]:pl-rail",
                notesOpen && "lg:[&_.cm-scroller]:pr-rail",
                readerMode && "hidden",
            ]}
            {@attach attachEditor}
        ></div>
    </section>

    <WriterActionDialog pending={pendingDialog} {pickerAvailable} onAnswer={(id, answer) => { dialogs?.answer(id, answer); }} onClose={() => { if (!readerMode) { editor?.focus(); } }} />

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
                    class="fixed top-1/2 left-1/2 z-51 w-[min(38rem,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 rounded-surface border border-rule bg-paper p-6 font-sans text-ink shadow-modal outline-none"
                >
                    <header class="flex items-start justify-between gap-s">
                        <div>
                            <Dialog.Title class="m-0 text-step-2 font-bold text-pretty text-ink">
                                {confirmModal.title}
                            </Dialog.Title>
                            <Dialog.Description class="mt-2 text-step-0 leading-relaxed text-muted">
                                {confirmModal.description}
                            </Dialog.Description>
                        </div>
                    </header>
                    <div class="mt-6 flex items-center justify-end gap-2">
                        <WriterButton
                            size="action"
                            type="button"
                            onclick={() => handleConfirmResult(false)}
                        >
                            Cancel
                        </WriterButton>
                        <WriterButton
                            variant="primary"
                            size="action"
                            destructive={confirmModal.destructive ?? false}
                            type="button"
                            onclick={() => handleConfirmResult(true)}
                        >
                            {confirmModal.confirmLabel ?? "Confirm"}
                        </WriterButton>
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
                    class="fixed top-1/2 left-1/2 z-51 w-[min(38rem,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 rounded-surface border border-rule bg-paper p-6 font-sans text-ink shadow-modal outline-none"
                >
                    <header class="flex items-start justify-between gap-s">
                        <div>
                            <Dialog.Title class="m-0 text-step-2 font-bold text-pretty text-ink">
                                {alertModal.title}
                            </Dialog.Title>
                            <Dialog.Description class="mt-2 text-step-0 leading-relaxed text-muted">
                                {alertModal.description}
                            </Dialog.Description>
                        </div>
                    </header>
                    <div class="mt-6 flex items-center justify-end">
                        <WriterButton
                            variant="primary"
                            size="action"
                            type="button"
                            onclick={handleAlertClose}
                        >
                            OK
                        </WriterButton>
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
</main>
