// A terminal's keyboard: a hidden textarea that takes keys and text.
// Text is taken from what changes in the field, not from `keydown`: on Android every key of an on-screen keyboard
// arrives as keyCode 229, and the keyboard composes, corrects and deletes in the field (Gboard correcting "teh" to
// "the " sends two Backspaces and "he "). The field keeps what was typed since the last key that moved the cursor some
// other way (Enter, arrows, a paste), so the keyboard's idea of the text matches the field's; in a field kept empty the
// keyboard would delete and correct text the field never had, which sends nothing.

import type { KeyInput } from "./ghostty.ts";
import { type StickyModifiers, stickyKey, typedChange } from "./typed-change.ts";

/** What the keyboard sends through: the shown terminal's encoders, the socket, and the key row's sticky modifiers. */
export type KeyboardSink = {
	readonly encodeKey: (input: KeyInput) => Uint8Array | undefined;
	readonly encodePaste: (text: string) => Uint8Array | undefined;
	/** Sends input bytes to the program (and brings the screen back to the bottom). */
	readonly send: (bytes: Uint8Array) => void;
	/** The key row's modifiers for this key; asking takes them (they apply once). */
	readonly modifiers: () => StickyModifiers;
	/** Whether a command takes `event` from the field (`useCommandTakes`): the field then leaves it to the dispatcher. */
	readonly takes: (event: KeyboardEvent) => boolean;
};

/** A long line in the field starts over once nothing is composed, so the field stays small. */
const FIELD_MAX = 500;

/** macOS types characters with Option: it is Alt only for keys that type nothing. */
const APPLE = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);

const encoder = new TextEncoder();

/** Keys that only modify others. */
const MODIFIER_KEYS: ReadonlySet<string> = new Set(["Shift", "Control", "Alt", "Meta", "CapsLock", "AltGraph"]);

/** The keyboard of one terminal view, on its hidden `field`. */
export class KeyboardInput {
	readonly #field: HTMLTextAreaElement;
	readonly #sink: KeyboardSink;
	/** The field's text the terminal got, its cursor after it. */
	#typed = "";
	#composing = false;
	readonly #removers: (() => void)[] = [];

	constructor(field: HTMLTextAreaElement, sink: KeyboardSink) {
		this.#field = field;
		this.#sink = sink;
		// Native events: React's `onBeforeInput` is a polyfill without `inputType`.
		this.#on("keydown", (event) => this.#keydown(event as KeyboardEvent));
		this.#on("beforeinput", (event) => this.#beforeInput(event as InputEvent));
		this.#on("input", () => this.#changed());
		this.#on("compositionstart", () => {
			this.#composing = true;
		});
		this.#on("compositionend", () => {
			this.#composing = false;
			this.#changed();
		});
		// Wherever the terminal's cursor is now, the field starts empty.
		this.#on("focus", () => this.clear());
		this.#on("paste", (event) => {
			event.preventDefault();
			this.paste((event as ClipboardEvent).clipboardData?.getData("text/plain") ?? "");
		});
	}

	/** Removes the field's listeners. */
	stop(): void {
		for (const remove of this.#removers) remove();
	}

	/** A key from the key row, with its modifiers. */
	key(input: KeyInput): void {
		const bytes = this.#sink.encodeKey(input);
		if (bytes !== undefined) this.#sink.send(bytes);
		this.clear();
	}

	/** Pasted text, as the program wants it (bracketed when it asked). */
	paste(text: string): void {
		const bytes = this.#sink.encodePaste(text);
		if (bytes !== undefined) this.#sink.send(bytes);
		this.clear();
	}

	/** Empties the field: the terminal's cursor moved some other way than typing into it. */
	clear(): void {
		this.#typed = "";
		if (this.#field.value !== "") this.#field.value = "";
	}

	/**
	 * The field's cursor moved without typing (Gboard's space bar slide): the terminal's cursor moves as far, and the
	 * field starts over empty, so further slides arrive as arrow keys.
	 */
	caretMoved(): void {
		const field = this.#field;
		if (document.activeElement !== field || this.#composing || field.value !== this.#typed) return;
		const { selectionStart, selectionEnd, value } = field;
		if (selectionStart !== selectionEnd || selectionEnd === value.length) return;
		const left = [...value.slice(selectionEnd)].length;
		const arrow = this.#sink.encodeKey({ code: "ArrowLeft", key: "ArrowLeft" });
		if (arrow !== undefined) this.#sink.send(repeat(arrow, left));
		this.clear();
	}

	#on(type: string, listener: (event: Event) => void): void {
		this.#field.addEventListener(type, listener);
		this.#removers.push(() => this.#field.removeEventListener(type, listener));
	}

	/** Typed text; the key row's Ctrl or Alt applies to a single character (`modified`). */
	#encodeText(text: string): { readonly bytes: Uint8Array; readonly modified: boolean } {
		const key = stickyKey(text, this.#sink.modifiers());
		const bytes = key === undefined ? undefined : this.#sink.encodeKey(key);
		return bytes === undefined ? { bytes: encoder.encode(text), modified: false } : { bytes, modified: true };
	}

	/** Sends what changed in the field. */
	#changed(): void {
		const value = this.#field.value;
		const { deleted, inserted } = typedChange(this.#typed, value);
		this.#typed = value;
		const parts: Uint8Array[] = [];
		const backspace = deleted > 0 ? this.#sink.encodeKey({ code: "Backspace", key: "Backspace" }) : undefined;
		if (backspace !== undefined) parts.push(repeat(backspace, deleted));
		let modified = false;
		if (inserted !== "") {
			const text = this.#encodeText(inserted);
			parts.push(text.bytes);
			modified = text.modified;
		}
		if (parts.length > 0) this.#sink.send(joined(parts));
		// Ctrl+C typed with the key row's Ctrl leaves no "c" on the line, and Enter ends it.
		if (modified || inserted.includes("\r") || (!this.#composing && value.length > FIELD_MAX)) this.clear();
	}

	#keydown(event: KeyboardEvent): void {
		if (event.isComposing || event.keyCode === 229 || event.key === "Dead" || event.key === "Unidentified") return;
		// The browser's own shortcuts: copy, paste, select all.
		if (event.metaKey || (event.ctrlKey && event.shiftKey && (event.code === "KeyC" || event.code === "KeyV")))
			return;
		// A modifier alone sends nothing and leaves the key row's sticky ones for the next key.
		if (MODIFIER_KEYS.has(event.key)) return;
		const named = event.key.length > 1;
		const sticky = this.#sink.modifiers();
		const alt = (event.altKey && !(APPLE && !named)) || sticky.alt;
		const ctrl = event.ctrlKey || sticky.ctrl;
		// Plain characters arrive as text input, which also covers on-screen keyboards and input methods.
		if (!named && !ctrl && !alt) return;
		// A key a command takes (Cmd+K's Ctrl+Shift+K, a key the person bound to the terminal's own commands) is the
		// dispatcher's: left alone, it runs the command, and the program never sees it.
		if (this.#sink.takes(event)) return;
		const bytes = this.#sink.encodeKey({
			code: event.code,
			key: event.key,
			shift: event.shiftKey,
			ctrl,
			alt,
			repeat: event.repeat,
		});
		if (bytes === undefined) return;
		event.preventDefault();
		this.#sink.send(bytes);
		this.clear();
	}

	/**
	 * Enter from a keyboard whose `keydown` said nothing (keyCode 229) is a key, with the key row's Ctrl or Alt (taken);
	 * Backspace from such a keyboard with nothing before the field's cursor (the field emptied by a paste, an Enter, a
	 * moved cursor) deletes nothing there, so it is the key itself (a deletion in the field's text is the field's change,
	 * `#changed`); undo and redo change nothing.
	 */
	#beforeInput(event: InputEvent): void {
		switch (event.inputType) {
			case "insertLineBreak":
			case "insertParagraph": {
				event.preventDefault();
				const { ctrl, alt } = this.#sink.modifiers();
				this.key({ code: "Enter", key: "Enter", ctrl, alt });
				return;
			}
			case "deleteContentBackward": {
				const field = this.#field;
				if (field.selectionStart !== 0 || field.selectionEnd !== 0) return;
				event.preventDefault();
				this.key({ code: "Backspace", key: "Backspace" });
				return;
			}
			case "historyUndo":
			case "historyRedo":
				event.preventDefault();
				return;
		}
	}
}

/** `bytes` `count` times over. */
function repeat(bytes: Uint8Array, count: number): Uint8Array {
	return joined(new Array<Uint8Array>(count).fill(bytes));
}

/** `parts` one after the other. */
function joined(parts: readonly Uint8Array[]): Uint8Array {
	const bytes = new Uint8Array(parts.reduce((length, part) => length + part.length, 0));
	let offset = 0;
	for (const part of parts) {
		bytes.set(part, offset);
		offset += part.length;
	}
	return bytes;
}
