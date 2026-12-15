// `TextEditor` (target §5, "A text per thing on the page"): CodeMirror 6 over an open `CollabText`. The person's edits
// go to the session at once (they show at once); the session's changes (others' edits, a correction) are applied as
// change sets, never by setting the whole text; others' cursors and selections show in their colours with their names.
// CodeMirror is the base's own copy: its documents and change sets are the session's, so no plugin bundles another.
//
// A `.ts` module (React's `createElement`): `/v1/web` loads in Node too, which takes no JSX.
//
// The document splits lines at `\n` only (`EditorState.lineSeparator`), as the session's text does, so a `\r` is a
// character on both sides and positions agree. A reader's editor is read-only: they select, and their cursor shows.

import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { markdown } from "@codemirror/lang-markdown";
import {
	Annotation,
	type ChangeSet,
	EditorState,
	type Extension,
	type Range,
	StateEffect,
	StateField,
	Transaction,
} from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView, keymap, WidgetType } from "@codemirror/view";
import { useMessages } from "@earendil-works/chord/react";
import { createElement, useLayoutEffect, useRef } from "react";
import { messages } from "../../../things/messages.ts";
import type { ShownCursor, TextSession } from "../../../things/text-session.ts";

/** What `TextEditor` takes: an open text, its language, and the label a screen reader names it by. */
export type TextEditorProps = {
	readonly session: TextSession;
	/** How the text is highlighted: Markdown, or plain text. */
	readonly language: "markdown" | "plain";
	readonly label: string;
	readonly className?: string;
};

/** Marks the transactions the session made (others' edits, corrections): they are not the person's edits. */
const FromSession = Annotation.define<boolean>();

/** Others' cursors, as the session places them now. */
const setCursors = StateEffect.define<readonly ShownCursor[]>();

/** The colours cursors take, by client number: the design tokens' message senders'. */
const COLOURS = 6;

/** CodeMirror over an open shared text (see the file's head). */
export function TextEditor({ session, language, label, className }: TextEditorProps) {
	const { t } = useMessages(messages);
	const parent = useRef<HTMLDivElement>(null);
	const agentName = t("textAgent");
	useLayoutEffect(() => {
		const element = parent.current;
		if (element === null) return;
		const view: EditorView = new EditorView({
			parent: element,
			state: EditorState.create({
				doc: session.text,
				extensions: [
					EditorState.lineSeparator.of("\n"),
					EditorState.readOnly.of(!session.writable),
					EditorView.lineWrapping,
					EditorView.contentAttributes.of({ "aria-label": label }),
					history(),
					keymap.of([...defaultKeymap, ...historyKeymap]),
					language === "markdown" ? markdown() : [],
					cursorsField(agentName),
					THEME,
					EditorView.updateListener.of((update) => {
						for (const transaction of update.transactions) {
							if (!transaction.docChanged || transaction.annotation(FromSession) === true) continue;
							const correction = session.edit(transaction.changes);
							// No dispatch inside an update: the correction follows on the next microtask.
							if (correction !== undefined) queueMicrotask(() => apply(view, correction));
						}
						if (update.selectionSet || update.docChanged) {
							const { anchor, head } = update.state.selection.main;
							session.select(anchor, head);
						}
					}),
				],
			}),
		});
		session.listen({
			changes: (changes) => {
				apply(view, changes);
				view.dispatch({ effects: setCursors.of(session.cursors()) });
			},
			cursors: () => view.dispatch({ effects: setCursors.of(session.cursors()) }),
			// The view shows the text as the owner kept it; the refusal's words are the screen's (its `CollabText`).
			refused: () => {},
		});
		view.dispatch({ effects: setCursors.of(session.cursors()) });
		return () => {
			session.listen(undefined);
			view.destroy();
		};
	}, [session, language, label, agentName]);
	return createElement("div", { className, "data-text-editor": "", ref: parent });
}

/** Applies the session's `changes` to `view`: not the person's edits, and no step of their undo history. */
function apply(view: EditorView, changes: ChangeSet): void {
	view.dispatch({ changes, annotations: [FromSession.of(true), Transaction.addToHistory.of(false)] });
}

/** Others' cursors as decorations: a selection's stretch tinted, a caret with the name above it; `agent` names an agent's. */
function cursorsField(agent: string): StateField<DecorationSet> {
	return StateField.define<DecorationSet>({
		create: () => Decoration.none,
		update: (cursors, transaction) => {
			for (const effect of transaction.effects) if (effect.is(setCursors)) return decorationsOf(effect.value, agent);
			// The person's own edits move them until the session places them again.
			return transaction.docChanged ? cursors.map(transaction.changes) : cursors;
		},
		provide: (field) => EditorView.decorations.from(field),
	});
}

/** `cursors` as decorations, sorted as CodeMirror takes them. */
function decorationsOf(cursors: readonly ShownCursor[], agent: string): DecorationSet {
	const ranges: Range<Decoration>[] = [];
	for (const cursor of cursors) {
		const colour = `var(--semantic-color-text-message-sender-${(cursor.client % COLOURS) + 1})`;
		const from = Math.min(cursor.anchor, cursor.head);
		const to = Math.max(cursor.anchor, cursor.head);
		if (to > from)
			ranges.push(
				Decoration.mark({
					attributes: { style: `background-color: color-mix(in srgb, ${colour} 20%, transparent)` },
				}).range(from, to),
			);
		ranges.push(
			Decoration.widget({ widget: new Caret(cursor.name === "" ? agent : cursor.name, colour), side: 1 }).range(
				cursor.head,
			),
		);
	}
	return Decoration.set(ranges, true);
}

/** Someone's caret: a coloured bar with their name over it. */
class Caret extends WidgetType {
	readonly name: string;
	readonly colour: string;

	constructor(name: string, colour: string) {
		super();
		this.name = name;
		this.colour = colour;
	}

	override eq(other: Caret): boolean {
		return other.name === this.name && other.colour === this.colour;
	}

	toDOM(): HTMLElement {
		const caret = document.createElement("span");
		caret.className = "p4-text-caret";
		caret.style.borderColor = this.colour;
		caret.dataset.textCaret = this.name;
		const name = document.createElement("span");
		name.className = "p4-text-caret-name";
		name.style.backgroundColor = this.colour;
		name.textContent = this.name;
		caret.append(name);
		return caret;
	}

	override ignoreEvent(): boolean {
		return true;
	}
}

/** The editor's look: Elanor's code font and colours, the carets' names over their bars. */
const THEME: Extension = EditorView.theme({
	"&": {
		color: "var(--semantic-color-text-primary)",
		backgroundColor: "transparent",
		height: "100%",
	},
	"&.cm-focused": { outline: "none" },
	".cm-scroller": {
		fontFamily: "var(--semantic-font-family-code)",
		lineHeight: "var(--semantic-typography-code-primary-line-height)",
	},
	".cm-content": { caretColor: "var(--semantic-color-text-primary)" },
	".p4-text-caret": {
		position: "relative",
		borderLeft: "2px solid",
		marginLeft: "-1px",
		marginRight: "-1px",
	},
	".p4-text-caret-name": {
		position: "absolute",
		bottom: "100%",
		left: "-2px",
		padding: "0 4px",
		borderRadius: "var(--semantic-dimension-radius-small)",
		color: "var(--semantic-color-text-on-primary-fill)",
		fontFamily: "var(--semantic-font-family-ui)",
		fontSize: "11px",
		lineHeight: "16px",
		whiteSpace: "nowrap",
		pointerEvents: "none",
		userSelect: "none",
	},
});
