// What a prompt editor does with what the browser is about to do, and what it did. Typing and deleting in text go
// through as the browser does them (spelling, autocorrect, dictation, input methods, its own word and line
// boundaries) and are read back from the DOM. Everything that touches a chip (deleting beside or across one, new
// lines, pasting, dropping, cutting, undo) is cancelled and done to the value instead, so one key removes one chip in
// every engine and the undo history is the editor's.
import type { BaseUIChangeEventDetails } from "@base-ui/react/types";
import { changeEventDetails } from "../utils/change-details.ts";
import { isApple } from "../utils/platform.ts";
import { type EditGroup, History } from "./history.ts";
import {
	caretAt,
	chipAt,
	chipsOf,
	isChip,
	normalize,
	offsetOfChip,
	offsetText,
	type PromptChip,
	type PromptSegment,
	type PromptValue,
	removedChips,
	replaceRange,
	sameValue,
	sliceValue,
	type TextRange,
	valueLength,
} from "./model.ts";
import { PromptView, type Rect } from "./view.ts";

/**
 * What Backspace or Delete does to the chip beside the caret: removes it (`whole`), selects it first and removes it
 * at the second press (`select`), or turns it back into its text (`revert`), so the suggestions open on it again.
 */
export type ChipDeletion = "whole" | "select" | "revert";

/** Why a prompt's value changes: Base UI's reasons where it has one, and in their style where it has none. */
export type PromptChangeReason =
	| "input-change"
	| "input-paste"
	| "input-cut"
	| "input-drop"
	| "history-undo"
	| "history-redo"
	| "chip-remove-press"
	| "item-press"
	| "imperative-action"
	| "form-reset";

/** What `onValueChange` is told besides the value, as Base UI's change events: `cancel()` keeps the value as it was. */
export type PromptChangeDetails<T extends PromptChip> = BaseUIChangeEventDetails<
	PromptChangeReason,
	{
		/** The chips the change removes. */
		readonly removed: readonly T[];
	}
>;

/** Which keys submit: Enter (Shift+Enter is a new line), or Cmd/Ctrl+Enter (Enter is a new line). */
export type SubmitShortcut = "enter" | "mod-enter";

/** Where `insert` puts what it inserts. */
export type InsertAt = "caret" | "end" | TextRange;

/** What a prompt editor does when it is asked from outside (`actionsRef`). */
export type PromptEditorActions<T extends PromptChip> = {
	/** Focuses the editor, with the caret at its start or end (default), or where it was. */
	focus(options?: { at?: "start" | "end" | "caret" }): void;
	/** Takes the focus from the editor (a phone's keyboard goes). */
	blur(): void;
	/**
	 * Inserts text, a chip or a value at the caret (default: where it was last, also while the editor has no focus),
	 * the end or a range, as one undo step. `startLine`: on a line of its own, after a line break unless it is at a
	 * line's start already.
	 */
	insert(
		content: string | T | PromptValue<T>,
		options?: { at?: InsertAt; startLine?: boolean; reason?: PromptChangeReason },
	): boolean;
	undo(): void;
	redo(): void;
	/**
	 * Forgets the undo history of `historyKey` (default: the document shown): undo starts at the value it shows next
	 * (the empty value after a message was sent, a message put back).
	 */
	clearHistory(historyKey?: string): void;
};

/**
 * Files pasted or dropped into the editor: where they go (the pasted-over selection, the point of a drop), and the
 * names of folders dropped with them, which are not among the files.
 */
export type PastedFilesDetails = { readonly at: TextRange; readonly folders: readonly string[] };

/** The editor as text, for what reads it by the caret (the suggestions). */
export type TextEditor = {
	/**
	 * The text before the caret, while the editor has the focus and nothing is selected; a chip is one character.
	 * While an input method composes, with what it has written so far.
	 */
	textBeforeCaret(): string | null;
	/** The caret's rectangle at `offset`, or `null` while there is nothing to measure. */
	caretRect(offset: number): Rect | null;
	/** The editable element, while it is in the page. */
	element(): HTMLElement | null;
	/** Calls `listener` when the text, the caret or the focus changed. */
	subscribe(listener: () => void): () => void;
	/** A handler that sees each key first, while it is set (an open list of suggestions); `true`: handled. */
	setKeyHandler(handler: ((event: KeyboardEvent) => boolean) | undefined): void;
};

/** The editor as its parts use it, whatever its chips: the element's binding, and the text interface. */
export type EditorBinding = TextEditor & {
	/** Binds the editable element (a ref callback). */
	bind(element: HTMLElement | null): (() => void) | undefined;
	/** Binds the element announcements are written into. */
	bindAnnouncer(element: HTMLElement | null): void;
	/** Removes the chip `id` (its remove button). */
	removeChip(id: string, event: MouseEvent): void;
	/** Focuses the editor where its caret was. */
	focus(): void;
};

/** What the editor needs from its owner, given anew at each render. */
export type EditorOptions<T extends PromptChip> = {
	/** Takes a change: tells the owner, and keeps the value if no one else does. */
	readonly onChange: (value: PromptValue<T>, details: PromptChangeDetails<T>) => void;
	readonly toText: (value: PromptValue<T>) => string;
	readonly chipDeletion: ChipDeletion | ((chip: T) => ChipDeletion);
	readonly describe: (chip: T) => string;
	readonly onSubmit: ((value: PromptValue<T>, event: KeyboardEvent) => void) | undefined;
	readonly submitShortcut: SubmitShortcut;
	readonly editable: boolean;
	readonly onPasteFiles: ((files: File[], details: PastedFilesDetails) => void) | undefined;
	/** A chip to put in for a pasted text instead of the text (a long one), or `undefined`: the text. */
	readonly pastedChip: ((text: string) => T | undefined) | undefined;
};

type Selection = TextRange | null;
type Step<T extends PromptChip> = { readonly value: PromptValue<T>; readonly selection: Selection };
/** An edit the owner has not shown back yet, and how it goes into the undo history once it has. */
type Edit<T extends PromptChip> = {
	readonly value: PromptValue<T>;
	readonly selection: Selection;
	readonly group: EditGroup | undefined;
};

/** How many documents' undo histories are kept (`historyKey`); the one shown longest ago goes first. */
const HISTORIES_KEPT = 20;

const escapeHtml = (text: string): string => text.replace(/[&<>"]/g, (character) => `&#${character.charCodeAt(0)};`);
const CLIP = "data-prompt-clip";

/** How far a deletion of `type` reaches, as `Selection.modify` names it. */
const granularity = (type: string): "word" | "lineboundary" | "character" =>
	type.includes("Word") ? "word" : type.includes("Line") ? "lineboundary" : "character";

export class Editor<T extends PromptChip> implements EditorBinding {
	options: EditorOptions<T>;
	/** The value as last committed or shown: edits build on it. */
	#latest: PromptValue<T>;
	/** The undo history of each document the editor has shown (`historyKey`), and the one it shows. */
	readonly #histories = new Map<string, History<Step<T>>>();
	#historyKey: string;
	#history: History<Step<T>>;
	/** The latest edit while the owner has not shown it back: it goes into the history once the owner does. */
	#edit: Edit<T> | undefined;
	/** The history shown was cleared: the next value shown is where it starts. */
	#cleared = false;
	#element: HTMLElement | undefined;
	#view: PromptView<T> | undefined;
	#announcer: HTMLElement | null = null;
	#focused = false;
	/** A pointer is pressing on the editor: the focus it gives comes with the caret where the press is. */
	#pressing = false;
	/** The caret or selection, as last known in the editor: where an insert goes while the focus is elsewhere. */
	#selection: TextRange | null = null;
	#composing = false;
	/**
	 * The chip selected for removal (a first Backspace beside it, or a tap on it), and the caret beside it: it stays
	 * selected while the caret stays there. Only the outline shows it: the caret stays collapsed, since a native range
	 * over a chip is drawn by iOS across the rest of its line, with handles.
	 */
	#armed: { readonly id: string; readonly caret: number } | undefined;
	/** Where the last typing or deletion left the caret: an edit elsewhere starts a new undo step. */
	#lastEnd = -1;
	#afterSpace = false;
	/** The range a drag inside the editor started from. */
	#dragged: TextRange | undefined;
	/** What was copied or cut from here last: pasted back here, its chips come back. */
	#clip: { readonly id: string; readonly value: PromptValue<T> } | undefined;
	/** The paste shortcut was pressed with Shift (Cmd/Ctrl+Shift+V): the paste that follows is text as text. */
	#pastePlain = false;
	#keyHandler: ((event: KeyboardEvent) => boolean) | undefined;
	readonly #listeners = new Set<() => void>();
	readonly #hostListeners = new Set<() => void>();
	#hosts: readonly { readonly chip: T; readonly content: HTMLElement }[] = [];

	constructor(options: EditorOptions<T>, value: PromptValue<T>, historyKey: string) {
		this.options = options;
		this.#latest = value;
		this.#historyKey = historyKey;
		this.#history = new History<Step<T>>({ value, selection: null });
		this.#histories.set(historyKey, this.#history);
	}

	// The element: bound while it is in the page (a React ref callback).

	bind = (element: HTMLElement | null): (() => void) | undefined => {
		if (!element) return undefined;
		this.#element = element;
		this.#view = new PromptView<T>(
			element,
			(chip) => this.options.describe(chip),
			() => {
				this.#hosts = this.#view?.hosts() ?? [];
				for (const listener of [...this.#hostListeners]) listener();
			},
		);
		this.#view.render(this.#latest);
		const unbind = this.#listen(element);
		return () => {
			unbind();
			this.#element = undefined;
			this.#view = undefined;
			this.#hosts = [];
			for (const listener of [...this.#hostListeners]) listener();
		};
	};

	bindAnnouncer = (element: HTMLElement | null): void => {
		this.#announcer = element;
	};

	/** The chips shown now with the elements to draw them in. */
	hosts = (): readonly { readonly chip: T; readonly content: HTMLElement }[] => this.#hosts;

	subscribeHosts = (listener: () => void): (() => void) => {
		this.#hostListeners.add(listener);
		return () => this.#hostListeners.delete(listener);
	};

	// The value.

	/**
	 * Shows the owner's value, in the undo history of `historyKey` (another key: another document, with a history of
	 * its own, taken up where it was left). The latest edit, shown back, goes into the history; another value (a reset
	 * after sending, a draft, an edit the owner did not take) shows as it is, an undo step of its own if it differs
	 * from the history's current step.
	 */
	show(value: PromptValue<T>, historyKey: string): void {
		if (historyKey !== this.#historyKey) {
			this.#historyKey = historyKey;
			this.#history = this.#histories.get(historyKey) ?? new History<Step<T>>({ value, selection: null });
			// The one shown now is the newest; past the limit, the one shown longest ago goes.
			this.#histories.delete(historyKey);
			this.#histories.set(historyKey, this.#history);
			for (const key of this.#histories.keys())
				if (this.#histories.size > HISTORIES_KEPT) this.#histories.delete(key);
			this.#edit = undefined;
			this.#armed = undefined;
			this.#selection = null;
			this.#lastEnd = -1;
		}
		const edit = this.#edit;
		this.#edit = undefined;
		const cleared = this.#cleared;
		this.#cleared = false;
		if (!cleared && edit && value === edit.value) {
			this.#history.record({ value, selection: edit.selection }, edit.group);
			return;
		}
		if (value === this.#latest) return;
		if (cleared) {
			this.#history = new History<Step<T>>({ value, selection: null });
			this.#histories.set(historyKey, this.#history);
		} else if (!sameValue(value, this.#history.current().value)) this.#history.record({ value, selection: null });
		this.#latest = value;
		this.#render(null);
		this.#emit();
	}

	#render(selection: Selection): void {
		this.#view?.render(this.#latest);
		if (selection && this.#focused) this.#view?.select(this.#clamp(selection));
	}

	#clamp({ start, end }: TextRange): TextRange {
		const length = valueLength(this.#latest);
		return { start: Math.min(start, length), end: Math.min(end, length) };
	}

	/** Commits an edit: tells the owner, who may cancel it, then shows it; it is recorded once the owner shows it back. */
	#commit(
		next: readonly PromptSegment<T>[],
		selection: Selection,
		reason: PromptChangeReason,
		event: Event | undefined,
		{ group, at, record = true }: { group?: EditGroup; at?: number; record?: boolean } = {},
	): boolean {
		if (group && at !== undefined && at !== this.#lastEnd) this.#history.seal();
		const before = this.#latest;
		const value = normalize(next);
		if (sameValue(before, value)) {
			this.#render(selection);
			return false;
		}
		const removed = removedChips(before, value);
		const details: PromptChangeDetails<T> = changeEventDetails(reason, event, undefined, { removed });
		this.options.onChange(value, details);
		if (details.isCanceled) {
			// What the browser did already is undone.
			this.#render(this.#view?.selection() ?? null);
			return false;
		}
		this.#latest = value;
		this.#edit = record ? { value, selection, group } : undefined;
		if (selection) this.#selection = selection;
		this.#lastEnd = group && selection ? selection.end : -1;
		this.#render(selection);
		for (const chip of removed) this.#announce(`Removed ${chip.label}`);
		this.#emit();
		return true;
	}

	/** Sets the value back to `value` (the form it is in was reset). */
	reset(value: PromptValue<T>, event: Event): void {
		this.#armed = undefined;
		this.#commit(value, caretAt(valueLength(value)), "form-reset", event);
	}

	#announce(message: string): void {
		const region = this.#announcer;
		if (!region) return;
		// The same words again are a change too.
		region.textContent = region.textContent === message ? `${message}\u00a0` : message;
	}

	#emit(): void {
		for (const listener of [...this.#listeners]) listener();
	}

	// Edits.

	#insert(
		content: readonly PromptSegment<T>[],
		range: TextRange,
		event: Event | undefined,
		reason: PromptChangeReason,
	) {
		const next = replaceRange(this.#latest, range, content);
		const end = range.start + valueLength(normalize(content));
		return this.#commit(next, caretAt(end), reason, event);
	}

	#insertTyped(text: string, range: TextRange, event: InputEvent): void {
		// A new word starts a new undo step.
		if (this.#afterSpace && /\S/.test(text)) this.#history.seal();
		this.#afterSpace = /\s$/.test(text);
		this.#commit(
			replaceRange(this.#latest, range, [text]),
			caretAt(range.start + text.length),
			"input-change",
			event,
			{
				group: "insert",
				at: range.start,
			},
		);
	}

	/** What the browser typed or deleted (or an input method wrote): read back from the DOM. */
	#readBack(event: InputEvent | undefined): void {
		const view = this.#view;
		if (!view) return;
		if (!this.options.editable) {
			view.render(this.#latest);
			return;
		}
		const next = view.read();
		const selection = view.selection() ?? caretAt(valueLength(normalize(next)));
		const deleting = event?.inputType.startsWith("delete") ?? false;
		const text = deleting ? "" : (event?.data ?? "");
		if (this.#afterSpace && /\S/.test(text)) this.#history.seal();
		if (text) this.#afterSpace = /\s$/.test(text);
		// Where the edit began: a deletion at the last known caret (the selection changes after the input), typing where
		// its text starts.
		const at = deleting ? (this.#selection?.end ?? selection.end) : selection.end - text.length;
		this.#commit(next, selection, "input-change", event, event ? { group: deleting ? "delete" : "insert", at } : {});
	}

	#deletion(chip: T): ChipDeletion {
		const { chipDeletion } = this.options;
		return typeof chipDeletion === "function" ? chipDeletion(chip) : chipDeletion;
	}

	/** The range the browser is about to change, in offsets, and whether it holds anything in the DOM. */
	#targetOf(event: InputEvent): { readonly range: TextRange; readonly empty: boolean } | null {
		const [target] = event.getTargetRanges();
		const view = this.#view;
		if (!target || !view) return null;
		const start = view.offsetAt(target.startContainer, target.startOffset);
		const end = view.offsetAt(target.endContainer, target.endOffset);
		return { range: { start: Math.min(start, end), end: Math.max(start, end) }, empty: target.collapsed };
	}

	/**
	 * Backspace or Delete (and their word and line forms). The browser deletes text; the editor takes over where a chip
	 * is beside the caret or in the range, and where only the anchors around a chip are in the way.
	 */
	#delete(event: InputEvent): void {
		const view = this.#view;
		const range = view?.selection();
		if (!view || !range) return;
		const type = event.inputType;
		// Cutting and dropping have events of their own.
		if (type === "deleteByCut" || type === "deleteByDrag") {
			event.preventDefault();
			return;
		}
		const take = (): boolean => {
			if (!event.cancelable) return false;
			event.preventDefault();
			this.#armed = undefined;
			return true;
		};
		if (range.start === range.end && /^delete(Content|Word)/.test(type)) {
			const neighbour = type.includes("Backward") ? range.start - 1 : range.start;
			const chip = chipAt(this.#latest, neighbour);
			if (chip && event.cancelable) {
				event.preventDefault();
				this.#removeChip(chip, neighbour, event);
				return;
			}
		}
		const target = this.#targetOf(event);
		if (!target) return;
		const reach = target.range;
		if (reach.start !== reach.end) {
			if (chipsOf(sliceValue(this.#latest, reach.start, reach.end)).length === 0) {
				this.#armed = undefined;
				return;
			}
			if (take()) this.#remove(reach, range, event);
			return;
		}
		// Only an anchor is in the way: the caret goes to its place in the text, and the deletion reaches as the
		// browser's would from there.
		if (target.empty || !take()) return;
		const selection = document.getSelection();
		if (!selection) return;
		view.select(range);
		selection.modify("extend", type.includes("Backward") ? "backward" : "forward", granularity(type));
		const extended = view.selection();
		if (extended && extended.start !== extended.end) this.#remove(extended, range, event);
	}

	/** Deletes `reach`, from a caret or selection at `from`. */
	#remove(reach: TextRange, from: TextRange, event: InputEvent): void {
		this.#commit(replaceRange(this.#latest, reach, []), caretAt(reach.start), "input-change", event, {
			group: "delete",
			at: from.end,
		});
	}

	/** One key on a chip: removes it, selects it first, or turns it back into its text. */
	#removeChip(chip: T, offset: number, event: InputEvent): void {
		const deletion = this.#deletion(chip);
		const range = { start: offset, end: offset + 1 };
		if (deletion === "select" && this.#armed?.id !== chip.id) {
			this.#arm(chip, event.inputType.includes("Backward") ? offset + 1 : offset);
			return;
		}
		this.#armed = undefined;
		const text = deletion === "revert" ? this.options.toText([chip]) : "";
		this.#commit(replaceRange(this.#latest, range, [text]), caretAt(offset + text.length), "input-change", event);
	}

	/** Selects `chip` for removal, the caret collapsed beside it (`caret`), and says so. */
	#arm(chip: T, caret: number): void {
		this.#armed = { id: chip.id, caret };
		this.#view?.select(caretAt(caret));
		this.#selection = caretAt(caret);
		this.#markSelected(caretAt(caret));
		const description = this.options.describe(chip);
		this.#announce(`${chip.label}${description ? `, ${description}` : ""}, selected. Press Backspace to remove it`);
	}

	/** Removes the chip `id` (its remove button). */
	removeChip(id: string, event: MouseEvent): void {
		if (!this.options.editable) return;
		const offset = offsetOfChip(this.#latest, id);
		if (offset < 0) return;
		this.#commit(
			replaceRange(this.#latest, { start: offset, end: offset + 1 }, []),
			caretAt(offset),
			"chip-remove-press",
			event,
		);
	}

	#undo(event: Event | undefined, step: Step<T> | undefined, reason: "history-undo" | "history-redo"): void {
		if (!step) return;
		this.#armed = undefined;
		this.#commit(step.value, step.selection ?? caretAt(valueLength(step.value)), reason, event, { record: false });
	}

	// The clipboard.

	#writeClipboard(data: DataTransfer | null, range: TextRange): void {
		if (!data) return;
		const value = sliceValue(this.#latest, range.start, range.end);
		const text = this.options.toText(value);
		const id = crypto.randomUUID();
		this.#clip = { id, value };
		data.setData("text/plain", text);
		data.setData("text/html", `<span ${CLIP}="${id}">${escapeHtml(text)}</span>`);
	}

	/**
	 * What `data` pastes into `range`: what was copied from here, with its chips, or plain text. A chip that is still in
	 * the value outside `range` comes as its text: its id names that one.
	 */
	#readClipboard(data: DataTransfer | null, range: TextRange): PromptSegment<T>[] {
		if (!data) return [];
		const clip = this.#clip;
		const pasted = new RegExp(`${CLIP}="([^"]+)"`).exec(data.getData("text/html"))?.[1];
		if (!clip || pasted !== clip.id) return [data.getData("text/plain").replace(/\r\n?/g, "\n")];
		const kept = new Set(chipsOf(replaceRange(this.#latest, range, [])).map((chip) => chip.id));
		return clip.value.map((segment) =>
			isChip(segment) && kept.has(segment.id) ? this.options.toText([segment]) : segment,
		);
	}

	// The selection.

	#markSelected(range: TextRange): void {
		const ids = new Set(chipsOf(sliceValue(this.#latest, range.start, range.end)).map((chip) => chip.id));
		if (this.#armed) ids.add(this.#armed.id);
		this.#view?.markSelected(ids);
	}

	// The text interface.

	textBeforeCaret(): string | null {
		const view = this.#focused ? this.#view : undefined;
		const range = view?.selection();
		if (!view || !range || range.start !== range.end) return null;
		return offsetText(sliceValue(this.#composing ? normalize(view.read()) : this.#latest, 0, range.start));
	}

	caretRect(offset: number): Rect | null {
		return this.#view?.rectAt(offset) ?? null;
	}

	element(): HTMLElement | null {
		return this.#element ?? null;
	}

	subscribe = (listener: () => void): (() => void) => {
		this.#listeners.add(listener);
		return () => this.#listeners.delete(listener);
	};

	setKeyHandler(handler: ((event: KeyboardEvent) => boolean) | undefined): void {
		this.#keyHandler = handler;
	}

	focus(): void {
		this.actions.focus({ at: "caret" });
	}

	// The actions.

	readonly actions: PromptEditorActions<T> = {
		focus: ({ at = "end" } = {}) => {
			const element = this.#element;
			if (!element) return;
			element.focus({ preventScroll: true });
			const length = valueLength(this.#latest);
			const caret =
				at === "start" ? caretAt(0) : at === "end" ? caretAt(length) : (this.#selection ?? caretAt(length));
			this.#view?.select(this.#clamp(caret));
		},
		blur: () => this.#element?.blur(),
		insert: (content, { at = "caret", startLine = false, reason = "imperative-action" } = {}) => {
			if (!this.options.editable) return false;
			// What an input method has written so far is the value's before anything goes in beside it.
			if (this.#composing) {
				this.#composing = false;
				this.#readBack(undefined);
			}
			const length = valueLength(this.#latest);
			const range = at === "end" ? caretAt(length) : at === "caret" ? (this.#selection ?? caretAt(length)) : at;
			const given = Array.isArray(content) ? content : [content];
			const before = offsetText(sliceValue(this.#latest, 0, range.start));
			const segments = startLine && before !== "" && !before.endsWith("\n") ? ["\n", ...given] : given;
			this.#history.seal();
			const done = this.#insert(segments, range, undefined, reason);
			this.#history.seal();
			return done;
		},
		undo: () => this.#undo(undefined, this.#history.undo(), "history-undo"),
		redo: () => this.#undo(undefined, this.#history.redo(), "history-redo"),
		clearHistory: (historyKey = this.#historyKey) => {
			if (historyKey !== this.#historyKey) {
				this.#histories.delete(historyKey);
				return;
			}
			// The value to start from may not be shown yet (the owner clears the history as it sends): the next is it.
			this.#history = new History<Step<T>>({ value: this.#latest, selection: null });
			this.#histories.set(historyKey, this.#history);
			this.#edit = undefined;
			this.#cleared = true;
		},
	};

	// The browser's events.

	#listen(element: HTMLElement): () => void {
		const view = (): PromptView<T> | undefined => this.#view;

		const onBeforeInput = (event: InputEvent) => {
			const type = event.inputType;
			if (!this.options.editable) {
				event.preventDefault();
				return;
			}
			if (type === "historyUndo" || type === "historyRedo") {
				event.preventDefault();
				if (type === "historyUndo") this.actions.undo();
				else this.actions.redo();
				return;
			}
			// Also while an input method composes: a chip beside it is the editor's to delete.
			if (type.startsWith("delete")) {
				this.#delete(event);
				return;
			}
			// A composition is the input method's until it ends.
			if (type === "insertCompositionText" || this.#composing) return;
			const range = view()?.selection();
			if (!range) return;
			if (type === "insertText" || type === "insertReplacementText") {
				const text = event.data ?? event.dataTransfer?.getData("text/plain") ?? "";
				const target = this.#targetOf(event)?.range ?? range;
				// Typing at a caret in text goes through, and is read back at `input`.
				if (
					type === "insertText" &&
					target.start === target.end &&
					!view()?.inHost(document.getSelection()?.anchorNode ?? null)
				)
					return;
				event.preventDefault();
				this.#insertTyped(text, target, event);
				return;
			}
			event.preventDefault();
			if (type === "insertParagraph" || type === "insertLineBreak") this.#insertTyped("\n", range, event);
			// Pasting, dropping and cutting have events of their own; formatting has no place in plain text.
			else if (type === "insertFromYank") this.#insertTyped(event.data ?? "", range, event);
		};

		const onInput = (event: Event) => {
			const input = event instanceof InputEvent ? event : undefined;
			// What an input method writes is read back when it ends; the suggestions read it meanwhile.
			if (this.#composing || input?.isComposing) {
				this.#emit();
				return;
			}
			this.#readBack(input);
		};

		const onKeyDown = (event: KeyboardEvent) => {
			// Safari sends the key that ends a composition after its end, as key 229.
			if (event.defaultPrevented || event.isComposing || this.#composing || event.keyCode === 229) return;
			if (this.#keyHandler?.(event)) {
				event.preventDefault();
				return;
			}
			const mod = isApple() ? event.metaKey : event.ctrlKey;
			const key = event.key.toLowerCase();
			if (mod && !event.altKey && key === "z") {
				event.preventDefault();
				if (this.options.editable) (event.shiftKey ? this.actions.redo : this.actions.undo)();
				return;
			}
			if (!isApple() && event.ctrlKey && key === "y") {
				event.preventDefault();
				if (this.options.editable) this.actions.redo();
				return;
			}
			if ((event.key === "ArrowLeft" || event.key === "ArrowRight") && !event.shiftKey && !mod && !event.altKey) {
				crossChip(event);
				return;
			}
			// A paste follows the key, or none (nothing to paste): this one's Shift is for that paste only.
			this.#pastePlain = mod && event.shiftKey && key === "v";
			if (mod && (key === "b" || key === "i" || key === "u")) {
				event.preventDefault();
				return;
			}
			if (event.key === "Enter") {
				const { onSubmit, submitShortcut } = this.options;
				const submits =
					submitShortcut === "enter" ? !event.shiftKey && !mod && !event.altKey : mod && !event.shiftKey;
				if (!submits || !onSubmit) return;
				event.preventDefault();
				onSubmit(this.#latest, event);
			}
		};

		/** An arrow beside a chip moves past it in one press: the anchors around it are caret stops of their own. */
		const crossChip = (event: KeyboardEvent) => {
			const range = view()?.selection();
			if (!range || range.start !== range.end) return;
			const forward = (event.key === "ArrowRight") !== (getComputedStyle(element).direction === "rtl");
			const target = forward ? range.end : range.start - 1;
			if (!chipAt(this.#latest, target)) return;
			event.preventDefault();
			view()?.select(caretAt(forward ? target + 1 : target));
		};

		const onCopy = (event: ClipboardEvent) => {
			const range = view()?.selection();
			if (!range || range.start === range.end) return;
			event.preventDefault();
			this.#writeClipboard(event.clipboardData, range);
		};

		const onCut = (event: ClipboardEvent) => {
			const range = view()?.selection();
			if (!range || range.start === range.end) return;
			event.preventDefault();
			if (!this.options.editable) return;
			this.#writeClipboard(event.clipboardData, range);
			this.#commit(replaceRange(this.#latest, range, []), caretAt(range.start), "input-cut", event);
		};

		/** Files go to the owner (`onPasteFiles`), to go in at `at`; `true`: there were some. */
		const takeFiles = (data: DataTransfer | null, at: TextRange): boolean => {
			// Safari may give a pasted image (a screenshot, a photo) only as an item, with no `files`.
			const files = data?.files.length
				? [...data.files]
				: [...(data?.items ?? [])].flatMap((item) => {
						const file = item.kind === "file" ? item.getAsFile() : null;
						return file ? [file] : [];
					});
			if (!files.length || !this.options.onPasteFiles) return false;
			// A dropped folder comes as a file too (empty, of no type); its entry says what it is.
			const folders = new Set(
				[...(data?.items ?? [])].flatMap((item) => {
					const entry = item.kind === "file" ? item.webkitGetAsEntry?.() : null;
					return entry?.isDirectory ? [entry.name] : [];
				}),
			);
			this.options.onPasteFiles(
				files.filter((file) => !folders.has(file.name)),
				{ at, folders: [...folders] },
			);
			return true;
		};

		const onPaste = (event: ClipboardEvent) => {
			event.preventDefault();
			const plain = this.#pastePlain;
			this.#pastePlain = false;
			const range = view()?.selection();
			if (!range || !this.options.editable || takeFiles(event.clipboardData, range)) return;
			const content = this.#readClipboard(event.clipboardData, range);
			if (!content.some((segment) => segment !== "")) return;
			this.#history.seal();
			// A text the owner puts in as a chip: the text is a step of the undo history of its own, so undo right after
			// the paste gives the text as text. Pasted with Shift, it is text at once.
			const [text] = content;
			const chip =
				!plain && content.length === 1 && typeof text === "string" ? this.options.pastedChip?.(text) : undefined;
			if (chip) {
				const asText = normalize(replaceRange(this.#latest, range, content));
				this.#history.record({ value: asText, selection: caretAt(range.start + valueLength(normalize(content))) });
				this.#history.seal();
			}
			this.#insert(chip ? [chip] : content, range, event, "input-paste");
			this.#history.seal();
		};

		const onDragStart = (event: DragEvent) => {
			const range = view()?.selection();
			if (!range || range.start === range.end) return;
			this.#dragged = range;
			this.#writeClipboard(event.dataTransfer, range);
		};

		const onDragEnd = () => {
			this.#dragged = undefined;
		};

		const onDragOver = (event: DragEvent) => {
			// Files may be dropped here when someone takes them.
			if (this.options.onPasteFiles && event.dataTransfer?.types.includes("Files")) event.preventDefault();
		};

		const onDrop = (event: DragEvent) => {
			event.preventDefault();
			const source = this.#dragged;
			this.#dragged = undefined;
			const current = view();
			if (!this.options.editable || !current) return;
			const point = pointFrom(event);
			let at = point ? current.offsetAt(point[0], point[1]) : valueLength(this.#latest);
			if (takeFiles(event.dataTransfer, caretAt(at))) return;
			let value = this.#latest;
			// A drag inside the editor moves what it dragged, unless it is dropped onto itself.
			if (source && !(event.ctrlKey || event.altKey)) {
				if (at > source.start && at < source.end) return;
				value = replaceRange(value, source, []);
				if (at >= source.end) at -= source.end - source.start;
			}
			const content = source
				? sliceValue(this.#latest, source.start, source.end)
				: this.#readClipboard(event.dataTransfer, caretAt(at));
			const next = replaceRange(value, caretAt(at), content);
			this.#history.seal();
			this.#commit(next, caretAt(at + valueLength(normalize(content))), "input-drop", event);
			this.#history.seal();
		};

		// A press on a chip of the focused editor selects it for removal, the caret after it: no native range, which iOS
		// would draw over the line with handles, and the keyboard stays up. Its remove button is its own.
		const onPointerDown = (event: PointerEvent) => {
			this.#pressing = true;
			const current = view();
			if (!current || !this.#focused || !this.options.editable || !(event.target instanceof Element)) return;
			const host = event.target.closest<HTMLElement>("[data-chip-id]");
			if (!host || event.target.closest("[data-chip-remove]")) return;
			const offset = offsetOfChip(this.#latest, host.dataset.chipId ?? "");
			const chip = chipAt(this.#latest, offset);
			if (!chip) return;
			event.preventDefault();
			this.#arm(chip, offset + 1);
		};

		const onCompositionStart = () => {
			this.#composing = true;
		};

		// What the input method committed is read back as one undo step.
		const onCompositionEnd = () => {
			if (!this.#composing) return;
			this.#composing = false;
			this.#history.seal();
			this.#readBack(undefined);
			this.#history.seal();
		};

		// A caret inside a chip's host moves to its edge; chips inside the selection show as selected.
		const onSelectionChange = () => {
			const selection = document.getSelection();
			const current = view();
			if (!current || !selection?.rangeCount || !element.contains(selection.anchorNode)) return;
			const range = current.selection();
			if (!range) return;
			if (current.inHost(selection.anchorNode) || current.inHost(selection.focusNode)) current.select(range);
			if (this.#armed && !(range.start === range.end && range.start === this.#armed.caret)) this.#armed = undefined;
			this.#selection = range;
			this.#markSelected(range);
			this.#emit();
		};

		// Focus from the keyboard or the app (Tab, a removed attachment's button handing it on) comes back with the
		// caret where it was; a press puts it where it presses.
		const onFocus = () => {
			const restore = !this.#pressing;
			this.#pressing = false;
			this.#focused = true;
			if (restore && this.#selection) view()?.select(this.#clamp(this.#selection));
			this.#emit();
		};

		// A lost `compositionend` cannot leave the editor composing.
		const onBlur = () => {
			this.#focused = false;
			this.#pressing = false;
			this.#composing = false;
			this.#armed = undefined;
			this.#view?.markSelected(new Set());
			this.#emit();
		};

		const stops: (() => void)[] = [];
		const on = <K extends keyof HTMLElementEventMap>(type: K, listener: (event: HTMLElementEventMap[K]) => void) => {
			element.addEventListener(type, listener);
			stops.push(() => element.removeEventListener(type, listener));
		};
		on("beforeinput", onBeforeInput);
		on("input", onInput);
		on("keydown", onKeyDown);
		on("copy", onCopy);
		on("cut", onCut);
		on("paste", onPaste);
		on("dragstart", onDragStart);
		on("dragend", onDragEnd);
		on("dragover", onDragOver);
		on("drop", onDrop);
		on("pointerdown", onPointerDown);
		on("compositionstart", onCompositionStart);
		on("compositionend", onCompositionEnd);
		on("focus", onFocus);
		on("blur", onBlur);
		document.addEventListener("selectionchange", onSelectionChange);
		stops.push(() => document.removeEventListener("selectionchange", onSelectionChange));
		if (document.activeElement === element) onFocus();
		return () => {
			for (const stop of stops) stop();
		};
	}
}

/** The point of the DOM under a drop, in the form the engine offers. */
function pointFrom(event: DragEvent): [Node, number] | null {
	const position = document.caretPositionFromPoint?.(event.clientX, event.clientY);
	if (position) return [position.offsetNode, position.offset];
	const range = document.caretRangeFromPoint?.(event.clientX, event.clientY);
	return range ? [range.startContainer, range.startOffset] : null;
}
