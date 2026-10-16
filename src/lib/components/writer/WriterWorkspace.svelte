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
        fallbackFileNames,
        hashText,
        normalizeMarkdownFileName,
        outlineItems,
        resolveTextSelector,
        sidecarName,
        type OutlineItem,
    } from "#lib/writer-document.js";
    import { Dialog } from "bits-ui";
    import { createHotkeys } from "@tanstack/svelte-hotkeys";
    import { tick, untrack } from "svelte";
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
        decodeSidecarJson,
        decodeRecovery,
        encodeSidecar,
        encodeRecovery,
        addNote as addManuscriptNote,
        updateNoteBody,
        setNoteResolved,
        deleteNote as deleteManuscriptNote,
        attachNote,
        editText,
        type Manuscript,
        type ManuscriptError,
        type WriterNote,
        type Recovery,
        type MappedAnchor,
        type OpenedManuscript,
        type SidecarSnapshot,
    } from "#lib/writer-manuscript.js";

    const RECOVERY_KEY = "schrijver:recovery:v1";
    const ACTION_BAR_KEY = "schrijver:action-bar:v1";
    const ZOOM_KEY = "schrijver:zoom:v1";
    const RECOVERY_DELAY = 600;
    const DEFAULT_FILE_NAME = "draft.md";
    const MIN_ZOOM = 50;
    const MAX_ZOOM = 300;
    const ZOOM_STEP = 10;
    type NlpParser = typeof import("compromise").default;
    type WriteGood = typeof import("write-good").default;
    interface PickerWindow extends Window {
        showDirectoryPicker?: (options?: {
            mode?: "read" | "readwrite";
        }) => Promise<FileSystemDirectoryHandle>;
    }
    interface FileSystemPermissionDescriptor {
        readonly mode?: "read" | "readwrite";
    }
    interface PermissionedFileSystemHandle {
        queryPermission?: (
            descriptor?: FileSystemPermissionDescriptor,
        ) => Promise<PermissionState>;
        requestPermission?: (
            descriptor?: FileSystemPermissionDescriptor,
        ) => Promise<PermissionState>;
    }
    interface OpenedFile {
        readonly file: File;
    }
    interface ManuscriptCandidate {
        readonly name: string;
        readonly label: string;
        readonly modifiedAt: number;
        readonly markdownHandle: FileSystemFileHandle;
        readonly sidecarHandle?: FileSystemFileHandle;
    }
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
    let manuscript = $state.raw<Manuscript>(createManuscript(""));
    const draft = $derived(manuscript.text);
    let fileName = $state(DEFAULT_FILE_NAME);
    const projectId = $derived(manuscript.id);
    let baselineHash = $state<string | undefined>();
    let dirty = $state(false);
    let journalSaved = $state(false);
    let saveState = $state<
        "idle" | "recovered" | "saving" | "saved" | "downloaded" | "error"
    >("idle");
    let recoveryAvailable = $state(true);
    let recoveryRestored = $state(false);
    let storageConflict = $state(false);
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
    const notes = $derived(manuscript.notes);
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
    let directoryHandle: FileSystemDirectoryHandle | undefined;
    let markdownHandle: FileSystemFileHandle | undefined;
    let sidecarHandle: FileSystemFileHandle | undefined;
    let pendingOpenDirectory: FileSystemDirectoryHandle | undefined;
    let manuscriptCandidates = $state.raw<ManuscriptCandidate[]>([]);
    let manuscriptDialogOpen = $state(false);
    let unsavedDialogOpen = $state(false);
    let manuscriptOpening = $state(false);
    let fallbackInput: HTMLInputElement | undefined;
    let recoveryTimer: ReturnType<typeof setTimeout> | undefined;
    let recoveryRevision = 0;
    let lastFallbackSaveTime = 0;
    let actionBarOpen = $state(loadInitialActionBar());
    let zoomLevel = $state(loadInitialZoom());
    let loadingProject = false;
    let malformedRecovery = false;
    let noteRefreshFrame: number | undefined;
    let recoveryNoticeFrame: number | undefined;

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
    interface PromptModalState {
        readonly title: string;
        readonly description?: string;
        readonly defaultValue?: string;
        readonly placeholder?: string;
        readonly confirmLabel?: string;
    }

    let confirmModal = $state<ConfirmModalState | null>(null);
    let confirmResolver: ((value: boolean) => void) | null = null;
    let alertModal = $state<AlertModalState | null>(null);
    let promptModal = $state<PromptModalState | null>(null);
    let promptValue = $state("");
    let promptResolver: ((value: string | null) => void) | null = null;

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

    function showPrompt(options: PromptModalState): Promise<string | null> {
        return new Promise((resolve) => {
            promptResolver = resolve;
            promptValue = options.defaultValue ?? "";
            promptModal = options;
        });
    }

    function handlePromptResult(confirmed: boolean): void {
        const resolver = promptResolver;
        const value = confirmed ? promptValue.trim() : null;
        promptResolver = null;
        promptModal = null;
        promptValue = "";
        resolver?.(value || null);
        if (!confirmed) {
            editor?.focus();
        }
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
            if (!refLink) {return;}

            clearHideTimer();
            if (activeTrigger === refLink) {return;}

            const href = refLink.getAttribute("href");
            if (!href?.startsWith("#")) {return;}

            const id = href.slice(1);
            const targetElement = document.getElementById(id);
            if (!targetElement) {return;}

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
            if (!link) {return;}

            const href = link.getAttribute("href");
            if (!href?.startsWith("#")) {return;}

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
    const attachEditor: Attachment<HTMLDivElement> = (editorElement) =>
        untrack(() => {
        const recovery = loadInitialRecovery();
        const initialDraft = recovery?.manuscript.text ?? "";
        const initialContext = recovery?.context;

        manuscript = recovery?.manuscript ?? createManuscript(crypto.randomUUID());
        fileName = recovery?.fileName ?? DEFAULT_FILE_NAME;
        baselineHash = recovery?.baselineHash;
        recoveryRevision = recovery?.revision ?? 0;
        recoveryRestored = Boolean(recovery);
        dirty = Boolean(recovery);
        journalSaved = Boolean(recovery);
        saveState = recovery ? "recovered" : "idle";
        outlineOpen = initialContext?.outlineOpen ?? false;
        notesOpen = initialContext?.notesOpen ?? false;
        activeNoteId = initialContext?.activeNoteId;
        editor = new EditorView({
            parent: editorElement,
            state: EditorState.create({
                doc: initialDraft,
                selection: {
                    anchor: clampPosition(
                        initialContext?.anchor ?? 0,
                        initialDraft.length,
                    ),
                    head: clampPosition(
                        initialContext?.head ?? 0,
                        initialDraft.length,
                    ),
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

                            if (!loadingProject) {
                                markDirty();
                            }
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

                            if (update.selectionSet) {
                                scheduleRecovery();
                            }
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
            }),
        });
        outline = outlineItems(editor.state);
        searchOpen = searchPanelOpen(editor.state);
        hasTextSelection = !editor.state.selection.main.empty;
        selectedText = hasTextSelection
            ? editor.state.doc.sliceString(
                  editor.state.selection.main.from,
                  editor.state.selection.main.to,
              )
            : "";
        canUndo = undoDepth(editor.state) > 0;
        canRedo = redoDepth(editor.state) > 0;
        canJumpToTop = editor.state.selection.main.anchor > 0;
        canJumpToEnd = editor.state.selection.main.anchor < editor.state.doc.length;
        requestAnimationFrame(() => {
            const scroller = editor?.scrollDOM;

            if (scroller && initialContext) {
                scroller.scrollTop = initialContext.scrollTop;
            }

            updateNotePositions();
        });
        editor.focus();

            return () => {
                flushRecovery();
                if (noteRefreshFrame !== undefined) {
                    cancelAnimationFrame(noteRefreshFrame);
                }
                if (recoveryNoticeFrame !== undefined) {
                    cancelAnimationFrame(recoveryNoticeFrame);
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

    async function openProject(): Promise<void> {
        const picker = window as PickerWindow;

        if (!picker.showDirectoryPicker) {
            fallbackInput?.click();
            return;
        }

        try {
            const nextDirectory = await picker.showDirectoryPicker({
                mode: "read",
            });
            const candidates = await manuscriptCandidatesIn(nextDirectory);

            if (candidates.length === 0) {
                showAlert("No Markdown files found in this folder.", "No files found");
                return;
            }

            if (candidates.length === 1) {
                const candidate = candidates[0];
                if (candidate) {
                    await openManuscriptCandidate(nextDirectory, candidate);
                }
                return;
            }

            pendingOpenDirectory = nextDirectory;
            manuscriptCandidates = candidates;
            manuscriptDialogOpen = true;
        } catch (error) {
            if (!isAbortError(error)) {
                saveState = "error";
                showAlert(error instanceof Error ? error.message : "Could not open the folder.", "Could not open folder");
            }
        }
    }

    async function openFallbackFiles(event: Event): Promise<void> {
        const input = event.currentTarget as HTMLInputElement;
        const openedFiles = [...(input.files ?? [])].map((file) => ({ file }));

        input.value = "";
        await openFiles(openedFiles);
    }

    async function openFiles(openedFiles: readonly OpenedFile[]): Promise<void> {
        const markdownFile = openedFiles.find((openedFile) =>
            /\.(?:md|markdown|txt)$/i.test(openedFile.file.name),
        );

        if (!markdownFile) {
            showAlert("Select a Markdown file to open.", "Select a file");
            return;
        }

        try {
            const notesFile = openedFiles.find(
                (openedFile) =>
                    openedFile.file.name === sidecarName(markdownFile.file.name),
            );
            const text = await markdownFile.file.text();
            const decoded = notesFile
                ? decodeSidecarJson(await notesFile.file.text(), text, markdownFile.file.name)
                : Result.succeed({
                      manuscript: createManuscript(crypto.randomUUID(), text),
                      fileName: markdownFile.file.name,
                  });
            if (Result.isFailure(decoded)) {
                saveState = "error";
                showAlert(decoded.failure.message, "Could not open file");
                return;
            }
            if (!(await loadDiskProject(decoded.success))) {
                return;
            }

            directoryHandle = undefined;
            markdownHandle = undefined;
            sidecarHandle = undefined;
        } catch (error) {
            saveState = "error";
            showAlert(error instanceof Error ? error.message : "Could not open the file.", "Could not open file");
        }
    }

    async function manuscriptCandidatesIn(
        directory: FileSystemDirectoryHandle,
    ): Promise<ManuscriptCandidate[]> {
        const candidates: ManuscriptCandidate[] = [];

        for await (const [name, handle] of directory.entries()) {
            if (
                handle.kind !== "file" ||
                !/\.(?:md|markdown|txt)$/i.test(name)
            ) {
                continue;
            }

            const file = await handle.getFile();
            const sidecarHandle = await existingFileHandle(
                directory,
                sidecarName(name),
            );

            candidates.push({
                name,
                label: manuscriptLabel(name),
                modifiedAt: file.lastModified,
                markdownHandle: handle,
                ...(sidecarHandle ? { sidecarHandle } : {}),
            });
        }

        return candidates.sort(
            (left, right) =>
                right.modifiedAt - left.modifiedAt ||
                left.name.localeCompare(right.name),
        );
    }

    async function chooseManuscriptCandidate(
        candidate: ManuscriptCandidate,
    ): Promise<void> {
        if (!pendingOpenDirectory || manuscriptOpening) {
            return;
        }

        manuscriptOpening = true;

        try {
            if (await openManuscriptCandidate(pendingOpenDirectory, candidate)) {
                closeManuscriptDialog();
            }
        } catch (error) {
            saveState = "error";
            showAlert(error instanceof Error ? error.message : "Could not open the file.", "Could not open file");
        } finally {
            manuscriptOpening = false;
        }
    }

    async function openManuscriptCandidate(
        nextDirectory: FileSystemDirectoryHandle,
        candidate: ManuscriptCandidate,
    ): Promise<boolean> {
        const markdownText = await (await candidate.markdownHandle.getFile()).text();
        const decoded = candidate.sidecarHandle
            ? decodeSidecarJson(await (await candidate.sidecarHandle.getFile()).text(), markdownText, candidate.name)
            : Result.succeed({
                  manuscript: createManuscript(crypto.randomUUID(), markdownText),
                  fileName: candidate.name,
              });
        if (Result.isFailure(decoded)) {
            saveState = "error";
            showAlert(decoded.failure.message, "Could not open file");
            return false;
        }
        if (!(await loadDiskProject(decoded.success))) {
            return false;
        }

        directoryHandle = nextDirectory;
        markdownHandle = candidate.markdownHandle;
        sidecarHandle = candidate.sidecarHandle;
        return true;
    }

    function handleManuscriptDialogOpenChange(open: boolean): void {
        manuscriptDialogOpen = open;

        if (!open && !manuscriptOpening) {
            closeManuscriptDialog();
        }
    }

    function closeManuscriptDialog(): void {
        manuscriptDialogOpen = false;
        manuscriptCandidates = [];
        pendingOpenDirectory = undefined;
    }

    async function loadDiskProject(
        opened: OpenedManuscript,
    ): Promise<boolean> {
        const { manuscript: nextManuscript, fileName: nextFileName } = opened;
        const markdownText = nextManuscript.text;
        const diskHash = hashText(markdownText);
        const reconnectingRecovery =
            dirty &&
            baselineHash === diskHash &&
            (projectId === nextManuscript.id || fileName === nextFileName);

        if (reconnectingRecovery) {
            fileName = nextFileName;
            saveState = "recovered";
            recoveryRestored = false;
            return true;
        }

        if (dirty && draft.trim()) {
            const confirmed = await showConfirm({
                title: "Discard unsaved changes?",
                description: "Opening another manuscript will discard your unsaved changes.",
                confirmLabel: "Discard",
                destructive: true,
            });
            if (!confirmed) {
                return false;
            }
        }

        loadingProject = true;
        replaceDraft(markdownText);
        loadingProject = false;
        fileName = nextFileName;
        manuscript = nextManuscript;
        baselineHash = diskHash;
        dirty = false;
        journalSaved = false;
        recoveryRestored = false;
        storageConflict = false;
        saveState = "saved";
        clearRecovery();
        refreshNoteDisplay();
        return true;
    }

    function createBlankDocument(): void {
        loadingProject = true;
        replaceDraft("", 0);
        loadingProject = false;
        fileName = DEFAULT_FILE_NAME;
        manuscript = createManuscript(crypto.randomUUID());
        noteTops = {};
        baselineHash = undefined;
        directoryHandle = undefined;
        markdownHandle = undefined;
        sidecarHandle = undefined;
        dirty = false;
        journalSaved = false;
        recoveryRestored = false;
        storageConflict = false;
        saveState = "idle";
        activeNoteId = undefined;
        autofocusNoteId = undefined;
        readerMode = false;
        clearRecovery();
        refreshNoteDisplay();
        if (editor) {
            outline = outlineItems(editor.state);
            editor.focus();
        }
    }

    function handleNew(): void {
        if (dirty) {
            unsavedDialogOpen = true;
        } else {
            createBlankDocument();
        }
    }

    function handleDiscardAndNew(): void {
        unsavedDialogOpen = false;
        createBlankDocument();
    }

    function handleCancelNew(): void {
        unsavedDialogOpen = false;
        editor?.focus();
    }

    async function handleSaveAndNew(): Promise<void> {
        unsavedDialogOpen = false;
        const saved = await saveProject();
        if (saved) {
            createBlankDocument();
        } else {
            editor?.focus();
        }
    }

    async function saveProject(): Promise<boolean> {
        const picker = window as PickerWindow;

        if (!markdownHandle && picker.showDirectoryPicker) {
            try {
                const nextDirectory = await picker.showDirectoryPicker({
                    mode: "readwrite",
                });
                const requestedName = await showPrompt({
                    title: "Save manuscript",
                    description: "Enter a file name for your manuscript.",
                    defaultValue: manuscriptLabel(fileName),
                    confirmLabel: "Save",
                });

                if (!requestedName) {
                    return false;
                }

                const nextFileName = normalizeMarkdownFileName(requestedName);

                directoryHandle = nextDirectory;
                fileName = nextFileName;
                markdownHandle = await nextDirectory.getFileHandle(nextFileName, {
                    create: true,
                });
                sidecarHandle = await nextDirectory.getFileHandle(
                    sidecarName(nextFileName),
                    { create: true },
                );
            } catch (error) {
                if (!isAbortError(error)) {
                    saveState = "error";
                }
                return false;
            }
        }

        if (!markdownHandle) {
            return await downloadProject();
        }

        if (!(await ensureReadWritePermission(directoryHandle ?? markdownHandle))) {
            markDirty();
            saveState = "error";
            showAlert("Grant folder edit permissions to save the manuscript and notes.", "Permission required");
            return false;
        }

        saveState = "saving";

        try {
            sidecarHandle ??= await directoryHandle?.getFileHandle(
                sidecarName(fileName),
                { create: true },
            );

            if (!sidecarHandle) {
                throw new Error("Could not create the notes file.");
            }

            await writeFile(markdownHandle, draft);
            await writeFile(
                sidecarHandle,
                `${JSON.stringify(currentSidecar(), null, 2)}\n`,
            );

            baselineHash = hashText(draft);
            dirty = false;
            journalSaved = false;
            recoveryRestored = false;
            saveState = "saved";
            clearRecovery();
            return true;
        } catch {
            markDirty();
            saveState = "error";
            return false;
        }
    }

    async function saveAsProject(): Promise<void> {
        const picker = window as PickerWindow;

        if (picker.showDirectoryPicker) {
            try {
                const nextDirectory = await picker.showDirectoryPicker({
                    mode: "readwrite",
                });
                const requestedName = await showPrompt({
                    title: "Save copy",
                    description: "Enter a file name for the new copy.",
                    defaultValue: manuscriptLabel(fileName),
                    confirmLabel: "Save copy",
                });

                if (!requestedName) {
                    return;
                }

                const nextFileName = normalizeMarkdownFileName(requestedName);

                directoryHandle = nextDirectory;
                fileName = nextFileName;
                markdownHandle = await nextDirectory.getFileHandle(nextFileName, {
                    create: true,
                });
                sidecarHandle = await nextDirectory.getFileHandle(
                    sidecarName(nextFileName),
                    { create: true },
                );

                await writeFile(markdownHandle, draft);
                await writeFile(
                    sidecarHandle,
                    `${JSON.stringify(currentSidecar(), null, 2)}\n`,
                );

                baselineHash = hashText(draft);
                dirty = false;
                journalSaved = false;
                recoveryRestored = false;
                saveState = "saved";
                clearRecovery();
            } catch (error) {
                if (!isAbortError(error)) {
                    saveState = "error";
                    showAlert(error instanceof Error ? error.message : "Could not save the file.", "Save error");
                }
            }
            return;
        }

        await downloadProject();
    }

    async function downloadProject(): Promise<boolean> {
        const requestedName = await showPrompt({
            title: "Download manuscript",
            description: "Enter a file name for the download.",
            defaultValue: manuscriptLabel(fileName),
            confirmLabel: "Download",
        });

        if (!requestedName) {
            return false;
        }

        try {
            lastFallbackSaveTime = Math.max(Date.now(), lastFallbackSaveTime + 1);
            const names = fallbackFileNames(
                requestedName,
                new Date(lastFallbackSaveTime),
            );

            downloadFile(names.markdown, draft, "text/markdown;charset=utf-8");
            downloadFile(
                names.sidecar,
                `${JSON.stringify(currentSidecar(names.markdown), null, 2)}\n`,
                "application/json;charset=utf-8",
            );
            saveState = "downloaded";
            dirty = true;
            journalSaved = false;
            flushRecovery();
            return true;
        } catch (error) {
            saveState = "error";
            showAlert(error instanceof Error ? error.message : "Could not prepare the download.", "Download error");
            return false;
        }
    }

    function downloadFile(name: string, content: string, type: string): void {
        const url = URL.createObjectURL(new Blob([content], { type }));
        const link = document.createElement("a");

        link.href = url;
        link.download = name;
        document.body.append(link);
        link.click();
        link.remove();
        URL.revokeObjectURL(url);
    }

    function manuscriptLabel(name: string): string {
        return name.replace(/\.(?:md|markdown|txt)$/i, "");
    }

    function formatModified(timestamp: number): string {
        return new Intl.DateTimeFormat(undefined, {
            month: "short",
            day: "numeric",
            hour: "numeric",
            minute: "2-digit",
        }).format(timestamp);
    }

    function replaceDraft(text: string, selectionAnchor = 0): void {
        if (!editor) {
            acceptManuscript(editText(manuscript, text, []));
            return;
        }

        const anchor = Math.max(0, Math.min(selectionAnchor, text.length));
        editor.dispatch({
            changes: { from: 0, to: editor.state.doc.length, insert: text },
            filter: false,
            selection: { anchor },
        });

        if (anchor === 0 && editor.scrollDOM) {
            editor.scrollDOM.scrollTop = 0;
        }
    }

    function addNote(forceDocument = false): void {
        if (!editor) {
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
        manuscript = result.success;
        return true;
    }

    function updateNote(id: string, body: string): void {
        if (acceptManuscript(updateNoteBody(manuscript, id, body, new Date().toISOString()))) {
            notesChanged();
        }
    }

    function resolveNote(id: string, resolved: boolean): void {
        if (acceptManuscript(setNoteResolved(manuscript, id, resolved, new Date().toISOString()))) {
            notesChanged();
        }
    }

    async function deleteNote(id: string): Promise<void> {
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
        markDirty();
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

    function markDirty(): void {
        dirty = true;
        journalSaved = false;

        if (saveState !== "downloaded") {
            saveState = "recovered";
        }

        scheduleRecovery();
    }

    function scheduleRecovery(): void {
        if (!dirty || storageConflict) {
            return;
        }

        if (recoveryTimer) {
            clearTimeout(recoveryTimer);
        }

        recoveryTimer = setTimeout(writeRecovery, RECOVERY_DELAY);
    }

    function flushRecovery(): void {
        if (recoveryTimer) {
            clearTimeout(recoveryTimer);
            recoveryTimer = undefined;
        }

        if (dirty && !storageConflict) {
            writeRecovery();
        }
    }

    function writeRecovery(): void {
        if (!editor || !dirty || storageConflict || malformedRecovery) {
            return;
        }

        recoveryRevision += 1;
        const selection = editor.state.selection.main;
        const encoded = encodeRecovery(manuscript, {
            fileName,
            ...(baselineHash ? { baselineHash } : {}),
            context: {
                anchor: selection.anchor,
                head: selection.head,
                scrollTop: editor.scrollDOM.scrollTop,
                ...(activeNoteId !== undefined ? { activeNoteId } : {}),
                outlineOpen,
                notesOpen,
            },
            updatedAt: new Date().toISOString(),
            revision: recoveryRevision,
        });
        if (Result.isFailure(encoded)) {
            recoveryAvailable = false;
            journalSaved = false;
            return;
        }
        try {
            localStorage.setItem(RECOVERY_KEY, encoded.success);
            recoveryAvailable = true;
            journalSaved = true;
        } catch {
            recoveryAvailable = false;
            journalSaved = false;
        }
    }

    function clearRecovery(): void {
        if (recoveryTimer) {
            clearTimeout(recoveryTimer);
            recoveryTimer = undefined;
        }
        if (malformedRecovery) {
            return;
        }
        try {
            localStorage.removeItem(RECOVERY_KEY);
        } catch {
            // The file save still succeeded; local recovery is secondary.
        }
    }

    // Temporary orchestration facade: ticket 04 removes this with the old workspace engine.
    function currentSidecar(markdownFile = fileName): SidecarSnapshot {
        return encodeSidecar(manuscript, markdownFile);
    }

    function scheduleInitialRecoveryNotice(description: string, title: string): void {
        // Dialog primitives must finish mounting before opening an initial failure notice.
        recoveryNoticeFrame = requestAnimationFrame(() => {
            recoveryNoticeFrame = undefined;
            if (editor) {
                showAlert(description, title);
            }
        });
    }

    function loadInitialRecovery(): Recovery | undefined {
        try {
            const result = decodeRecovery(localStorage.getItem(RECOVERY_KEY));
            if (Result.isSuccess(result)) {
                return result.success;
            }
            malformedRecovery = true;
            recoveryAvailable = false;
            scheduleInitialRecoveryNotice(`${result.failure.message} The original recovery copy is retained.`, "Could not restore recovery");
        } catch {
            recoveryAvailable = false;
            scheduleInitialRecoveryNotice("Local recovery storage is unavailable. Your manuscript is still editable.", "Recovery unavailable");
        }
        return undefined;
    }

    function handleVisibilityChange(): void {
        if (document.visibilityState === "hidden") {
            flushRecovery();
        }
    }

    function handlePageHide(): void {
        flushRecovery();
    }

    function handleBeforeUnload(event: BeforeUnloadEvent): void {
        flushRecovery();

        if (dirty && !recoveryAvailable) {
            event.preventDefault();
        }
    }

    function handleStorage(event: StorageEvent): void {
        if (event.key !== RECOVERY_KEY) {
            return;
        }

        const decoded = decodeRecovery(event.newValue);
        if (Result.isFailure(decoded)) {
            malformedRecovery = true;
            recoveryAvailable = false;
            storageConflict = true;
            showAlert(`${decoded.failure.message} The original recovery copy is retained.`, "Recovery unavailable");
            return;
        }
        const other = decoded.success;
        if (other && other.revision > recoveryRevision) {
            storageConflict = true;
        }
    }

    function keepThisTab(): void {
        storageConflict = false;
        markDirty();
        flushRecovery();
    }

    function reloadOtherRecovery(): void {
        location.reload();
    }

    async function existingFileHandle(
        directory: FileSystemDirectoryHandle,
        name: string,
    ): Promise<FileSystemFileHandle | undefined> {
        try {
            return await directory.getFileHandle(name);
        } catch (error) {
            if (error instanceof DOMException && error.name === "NotFoundError") {
                return undefined;
            }

            throw error;
        }
    }

    async function writeFile(
        handle: FileSystemFileHandle,
        content: string,
    ): Promise<void> {
        const writable = await handle.createWritable();

        await writable.write(content);
        await writable.close();
    }

    async function ensureReadWritePermission(
        handle: FileSystemHandle,
    ): Promise<boolean> {
        const permissioned = handle as FileSystemHandle &
            PermissionedFileSystemHandle;

        if (!permissioned.queryPermission || !permissioned.requestPermission) {
            return true;
        }

        const descriptor = { mode: "readwrite" } as const;

        if ((await permissioned.queryPermission(descriptor)) === "granted") {
            return true;
        }

        return (await permissioned.requestPermission(descriptor)) === "granted";
    }

    function clampPosition(position: number, length: number): number {
        return Math.min(Math.max(position, 0), length);
    }

    function isAbortError(error: unknown): boolean {
        return error instanceof DOMException && error.name === "AbortError";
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

<svelte:window
	onbeforeunload={handleBeforeUnload}
	onkeydown={handleEscape}
	onpagehide={handlePageHide}
	onstorage={handleStorage}
/>
<svelte:document onvisibilitychange={handleVisibilityChange} />

<a
	href="#writing-surface"
	class="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded focus:border focus:border-rule focus:bg-paper focus:px-3 focus:py-1.5 focus:font-sans focus:text-[0.78rem] focus:font-medium focus:text-accent-ink focus:shadow-md focus:outline-2 focus:outline-accent"
>
	Skip to writing surface
</a>

<main
	class="group grid h-screen min-h-screen grid-rows-[auto_minmax(0,1fr)_auto] overflow-hidden bg-page font-mono text-ink"
	data-focused={focusMode && focusScope !== "all"}
	style:--editor-zoom-factor={zoomLevel / 100}
>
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

    <section id="writing-surface" class="relative min-h-0 flex-1 overflow-hidden p-0" aria-label="Writing surface">
        {#if recoveryRestored}
            <div
                class="absolute top-xs left-1/2 z-30 flex max-w-[min(42rem,calc(100vw-2rem))] -translate-x-1/2 items-center gap-2xs rounded-md border border-rule bg-paper/98 px-3 py-2 font-sans text-[0.82rem] text-ink shadow-[0_8px_24px_rgba(0,0,0,0.06)] backdrop-blur-md max-[42rem]:right-2xs max-[42rem]:left-2xs max-[42rem]:translate-x-0 max-[42rem]:flex-wrap"
                role="status"
                aria-live="polite"
            >
                <span class="flex-1">Restored unsaved changes from local storage.</span>
                <button
                    class="cursor-pointer rounded border border-rule bg-paper px-2.5 py-1 text-[0.76rem] font-medium text-muted hover:border-accent hover:text-accent-ink focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-1 transition-colors"
                    type="button"
                    onclick={() => (recoveryRestored = false)}
                >
                    Dismiss
                </button>
            </div>
        {/if}
        {#if storageConflict}
            <div
                class="absolute top-xs left-1/2 z-30 flex max-w-[min(42rem,calc(100vw-2rem))] -translate-x-1/2 items-center gap-2xs rounded-md border border-[color-mix(in_srgb,var(--color-mark)_45%,var(--color-rule))] bg-paper/98 px-3 py-2 font-sans text-[0.82rem] text-ink shadow-[0_8px_24px_rgba(0,0,0,0.06)] backdrop-blur-md max-[42rem]:right-2xs max-[42rem]:left-2xs max-[42rem]:translate-x-0 max-[42rem]:flex-wrap"
                role="alert"
                aria-live="assertive"
            >
                <span class="flex-1">Another tab updated this manuscript with newer changes.</span>
                <button
                    class="cursor-pointer rounded border border-rule bg-paper px-2.5 py-1 text-[0.76rem] font-medium text-muted hover:border-accent hover:text-accent-ink focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-1 transition-colors"
                    type="button"
                    onclick={reloadOtherRecovery}
                >
                    Load latest
                </button>
                <button
                    class="cursor-pointer rounded border border-rule bg-paper px-2.5 py-1 text-[0.76rem] font-medium text-muted hover:border-accent hover:text-accent-ink focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-1 transition-colors"
                    type="button"
                    onclick={keepThisTab}
                >
                    Keep this tab
                </button>
            </div>
        {/if}
        <WriterPanels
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

    <Dialog.Root
        open={manuscriptDialogOpen}
        onOpenChange={handleManuscriptDialogOpenChange}
    >
        {#if manuscriptCandidates.length > 0}
            <Dialog.Portal>
                <Dialog.Overlay class="fixed inset-0 z-50 bg-ink/20 backdrop-blur-xs" />
                <Dialog.Content
                    class="fixed top-1/2 left-1/2 z-51 grid max-h-[min(36rem,calc(100svh-2rem))] w-[min(34rem,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 grid-rows-[auto_minmax(0,1fr)] overscroll-contain rounded-md border border-rule bg-paper p-6 font-sans text-ink shadow-[0_16px_40px_rgba(0,0,0,0.08)] outline-none"
                >
                    <header class="flex items-start justify-between gap-s">
                        <div>
                            <Dialog.Title class="text-[1.1rem] font-bold text-pretty">
                                Open manuscript
                            </Dialog.Title>
                            <Dialog.Description class="mt-3xs text-[0.82rem] leading-relaxed text-muted">
                                Select a manuscript to open. Matching notes load automatically.
                            </Dialog.Description>
                        </div>
                        <Dialog.Close
                            class="shrink-0 cursor-pointer rounded border border-rule bg-paper px-2.5 py-1 text-[0.76rem] font-medium text-muted hover:border-accent hover:text-accent-ink focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-1 disabled:cursor-default disabled:opacity-50 transition-colors"
                            disabled={manuscriptOpening}
                            type="button"
                        >
                            Cancel
                        </Dialog.Close>
                    </header>
                    <div class="mt-s grid min-h-0 gap-2 overflow-y-auto overscroll-y-contain">
                        {#each manuscriptCandidates as candidate (candidate.name)}
                            <button
                                aria-label={`Open ${candidate.name}`}
                                class="grid w-full cursor-pointer gap-1.5 rounded border border-rule bg-page/60 p-3 text-left text-ink transition-all hover:border-accent hover:bg-paper hover:shadow-[0_2px_8px_rgba(0,0,0,0.04)] focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-1 disabled:cursor-default disabled:opacity-50"
                                disabled={manuscriptOpening}
                                type="button"
                                onclick={() => void chooseManuscriptCandidate(candidate)}
                            >
                                <span class="flex items-baseline justify-between gap-s">
                                    <span class="truncate font-semibold text-[0.88rem]">{candidate.label}</span>
                                    <span
                                        class={[
                                            "shrink-0 text-[0.72rem] font-medium",
                                            candidate.sidecarHandle ? "text-accent-ink" : "text-muted",
                                        ]}
                                    >
                                        {candidate.sidecarHandle ? "Notes found" : "No notes"}
                                    </span>
                                </span>
                                <span class="flex items-baseline justify-between gap-s text-[0.72rem] text-muted font-mono">
                                    <span>{candidate.name}</span>
                                    <span>Modified {formatModified(candidate.modifiedAt)}</span>
                                </span>
                            </button>
                        {/each}
                    </div>
                </Dialog.Content>
            </Dialog.Portal>
        {/if}
    </Dialog.Root>

    <Dialog.Root
        open={unsavedDialogOpen}
        onOpenChange={(open) => {
            unsavedDialogOpen = open;
            if (!open) {
                editor?.focus();
            }
        }}
    >
        <Dialog.Portal>
            <Dialog.Overlay class="fixed inset-0 z-50 bg-ink/20 backdrop-blur-xs" />
            <Dialog.Content
                class="fixed top-1/2 left-1/2 z-51 w-[min(28rem,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 rounded-md border border-rule bg-paper p-6 font-sans text-ink shadow-[0_16px_40px_rgba(0,0,0,0.08)] outline-none"
            >
                <header class="flex items-start justify-between gap-s">
                    <div>
                        <Dialog.Title class="text-[1.1rem] font-bold text-pretty">
                            Unsaved changes
                        </Dialog.Title>
                        <Dialog.Description class="mt-2 text-[0.82rem] leading-relaxed text-muted">
                            Save changes to "{manuscriptLabel(fileName)}" before creating a new manuscript?
                        </Dialog.Description>
                    </div>
                </header>
                <div class="mt-6 flex items-center justify-end gap-2">
                    <button
                        class="cursor-pointer rounded border border-rule bg-paper px-3 py-1.5 text-[0.78rem] font-medium text-muted hover:border-mark hover:text-mark focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-1 transition-colors"
                        type="button"
                        onclick={handleDiscardAndNew}
                    >
                        Discard
                    </button>
                    <button
                        class="cursor-pointer rounded border border-rule bg-paper px-3 py-1.5 text-[0.78rem] font-medium text-muted hover:border-accent hover:text-accent-ink focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-1 transition-colors"
                        type="button"
                        onclick={handleCancelNew}
                    >
                        Cancel
                    </button>
                    <button
                        class="cursor-pointer rounded border border-accent bg-accent px-3.5 py-1.5 text-[0.78rem] font-medium text-paper hover:bg-accent-ink focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-1 transition-colors"
                        type="button"
                        onclick={() => void handleSaveAndNew()}
                    >
                        Save
                    </button>
                </div>
            </Dialog.Content>
        </Dialog.Portal>
    </Dialog.Root>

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

    <Dialog.Root
        open={promptModal !== null}
        onOpenChange={(open) => {
            if (!open) {
                handlePromptResult(false);
            }
        }}
    >
        {#if promptModal}
            <Dialog.Portal>
                <Dialog.Overlay class="fixed inset-0 z-50 bg-ink/20 backdrop-blur-xs" />
                <Dialog.Content
                    class="fixed top-1/2 left-1/2 z-51 w-[min(28rem,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 rounded-md border border-rule bg-paper p-6 font-sans text-ink shadow-[0_16px_40px_rgba(0,0,0,0.08)] outline-none"
                >
                    <form
                        onsubmit={(event) => {
                            event.preventDefault();
                            handlePromptResult(true);
                        }}
                    >
                        <header class="flex items-start justify-between gap-s">
                            <div>
                                <Dialog.Title class="text-[1.1rem] font-bold text-pretty">
                                    {promptModal.title}
                                </Dialog.Title>
                                {#if promptModal.description}
                                    <Dialog.Description class="mt-2 text-[0.82rem] leading-relaxed text-muted">
                                        {promptModal.description}
                                    </Dialog.Description>
                                {/if}
                            </div>
                        </header>
                        <div class="mt-4">
                            <input
                                class="w-full rounded border border-rule bg-page px-3 py-2 text-[0.88rem] text-ink outline-none transition-colors placeholder:text-muted/60 focus:border-accent focus:bg-paper focus:ring-1 focus:ring-accent"
                                placeholder={promptModal.placeholder ?? "File name"}
                                type="text"
                                bind:value={promptValue}
                            />
                        </div>
                        <div class="mt-6 flex items-center justify-end gap-2">
                            <button
                                class="cursor-pointer rounded border border-rule bg-paper px-3 py-1.5 text-[0.78rem] font-medium text-muted hover:border-accent hover:text-accent-ink focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-1 transition-colors"
                                type="button"
                                onclick={() => handlePromptResult(false)}
                            >
                                Cancel
                            </button>
                            <button
                                class="cursor-pointer rounded border border-accent bg-accent px-3.5 py-1.5 text-[0.78rem] font-medium text-paper hover:bg-accent-ink focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-1 transition-colors disabled:cursor-default disabled:opacity-50"
                                disabled={!promptValue.trim()}
                                type="submit"
                            >
                                {promptModal.confirmLabel ?? "OK"}
                            </button>
                        </div>
                    </form>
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
        onchange={(event) => void openFallbackFiles(event)}
    />
</main>
