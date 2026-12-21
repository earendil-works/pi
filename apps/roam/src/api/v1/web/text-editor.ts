// `TextEditor` (target §4, "A text per thing", "The page"): CodeMirror 6 over an open `CollabText`. The person's edits
// go to the session at once (they show at once); the session's changes (others' edits, a correction) are applied as
// change sets, never by setting the whole text; others' cursors and selections show in their colours with their names
// (an agent's by its session's name where the reader is present in it, else "Agent": target §8, "Hidden names").
// CodeMirror is the base's own copy: its documents and change sets are the session's, so no plugin bundles another.
//
// A `.ts` module (React's `createElement`): `/v1/web` loads in Node too, which takes no JSX.
//
// The document splits lines at `\n` only (`EditorState.lineSeparator`), as the session's text does, so a `\r` is a
// character on both sides and positions agree. A reader's editor is read-only: they select, and their cursor shows.

import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { markdown } from "@codemirror/lang-markdown";
import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import {
	Annotation,
	type ChangeSet,
	Compartment,
	EditorState,
	type Extension,
	type Range,
	StateEffect,
	StateField,
	Transaction,
} from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView, keymap, WidgetType } from "@codemirror/view";
import { useMessages } from "@earendil-works/chord/react";
import { tags } from "@lezer/highlight";
import { createElement, Fragment, Suspense, useLayoutEffect, useRef, useState } from "react";
import { ErrorLine } from "../../../things/contract.web.ts";
import { useTargetNames } from "../../../things/lists-page.ts";
import { messages } from "../../../things/messages.ts";
import type { ShownCursor } from "../../../things/text-session.ts";
import { useErrorText } from "../../../things/texts.ts";
import type { SessionId } from "../shared/ids.ts";
import type { CollabText } from "./collab-text.ts";

/** What `TextEditor` takes: an open text (`useCollabText`'s), its language, and the label a screen reader names it by. */
export type TextEditorProps = {
	readonly text: Extract<CollabText, { readonly kind: "open" }>;
	/** How the text is highlighted: Markdown, or plain text. */
	readonly language: "markdown" | "plain";
	readonly label: string;
	readonly className?: string;
};

/** Marks the transactions the session made (others' edits, corrections): they are not the person's edits. */
const FromSession = Annotation.define<boolean>();

/** Whether the person may type: reconfigured as Write comes and goes. */
const READ_ONLY = new Compartment();

/** The name a screen reader gives the editor: reconfigured as it changes (the page's language), keeping the editor. */
const LABEL = new Compartment();

/** Others' cursors, as the session places them now. */
const setCursors = StateEffect.define<readonly ShownCursor[]>();

/** The colours cursors take, by client number: the design tokens' message senders'. */
const COLOURS = 6;

const NO_SESSIONS: readonly SessionId[] = [];

/** CodeMirror over an open shared text (see the file's head). */
export function TextEditor({ text, language, label, className }: TextEditorProps) {
	const { session, writable } = text;
	const { t } = useMessages(messages);
	const parent = useRef<HTMLDivElement>(null);
	const views = useRef<EditorView>(undefined);
	// The last edit refused for good (past the text's bound, Write gone, an edit nobody could confirm): its words shown
	// under the editor until the person types again. A ref beside it, so typing clears it without a render a keystroke.
	const [refusal, setRefusal] = useState<{ readonly error: unknown }>();
	const refused = useRef(false);
	// The sessions whose agents' carets show, named together (one names hold, never one per caret): by name where this
	// reader is present in the session, else by the word for an agent (target §8, "Hidden names").
	const [sessions, setSessions] = useState<readonly SessionId[]>(NO_SESSIONS);
	const agents = useTargetNames({ workspaces: sessions }).workspaces;
	const agentWord = t("textAgent");
	// A caret's name, as the latest render has it: carets drawn from now on take it.
	const nameOf = useRef<(cursor: ShownCursor) => string>(() => "");
	useLayoutEffect(() => {
		nameOf.current = (cursor) => {
			if (cursor.kind === "person") return cursor.name;
			const named = agents.get(cursor.session);
			return named?.present === true ? named.name : agentWord;
		};
		// Drawn again: a session's name came, changed or went.
		views.current?.dispatch({ effects: setCursors.of(session.cursors()) });
	}, [agents, agentWord, session]);
	// Whether the person may type, as the latest render has it: a new editor starts with it.
	const writing = useRef(writable);
	// Before the effect making the editor: a grant change reconfigures the editor there is (keeping its history and
	// selection), and an editor made in the same commit reads the new value.
	useLayoutEffect(() => {
		writing.current = writable;
		views.current?.dispatch({ effects: READ_ONLY.reconfigure(readOnly(writable)) });
	}, [writable]);
	const labelNow = useRef(label);
	useLayoutEffect(() => {
		labelNow.current = label;
		views.current?.dispatch({ effects: LABEL.reconfigure(labelled(label)) });
	}, [label]);
	useLayoutEffect(() => {
		const element = parent.current;
		if (element === null) return;
		// CodeMirror's styles go into a shadow root's adopted style sheets: in the document they would be an inline
		// `<style>`, which the page's CSP (`style-src 'self'`) refuses. The design tokens (custom properties) and fonts
		// still reach in.
		const shadow = element.shadowRoot ?? shadowOf(element);
		const holder = element.ownerDocument.createElement("div");
		// CSSOM, not a style attribute: the CSP allows the one, not the other (so do CodeMirror's own styles). The editor
		// fills its box and scrolls in it: a long text never grows the page.
		holder.style.height = "100%";
		shadow.append(holder);
		const view: EditorView = new EditorView({
			parent: holder,
			root: shadow,
			state: EditorState.create({
				doc: session.text,
				extensions: [
					EditorState.lineSeparator.of("\n"),
					// Reconfigured by the effect above, which follows Write.
					READ_ONLY.of(readOnly(writing.current)),
					EditorView.lineWrapping,
					LABEL.of(labelled(labelNow.current)),
					history(),
					keymap.of([...defaultKeymap, ...historyKeymap]),
					language === "markdown" ? [markdown(), syntaxHighlighting(MARKDOWN_COLOURS)] : [],
					cursorsField((cursor) => nameOf.current(cursor)),
					THEME,
					EditorView.updateListener.of((update) => {
						for (const transaction of update.transactions) {
							if (!transaction.docChanged || transaction.annotation(FromSession) === true) continue;
							if (refused.current) {
								refused.current = false;
								setRefusal(undefined);
							}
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
		// Others' cursors placed now, and their agents' sessions named.
		const placeCursors = () => {
			const cursors = session.cursors();
			setSessions((now) => sessionsOf(cursors, now));
			view.dispatch({ effects: setCursors.of(cursors) });
		};
		session.listen({
			changes: (changes) => {
				apply(view, changes);
				placeCursors();
			},
			cursors: placeCursors,
			// The view shows the text as the owner kept it (the refused edit taken back); the words say why.
			refused: (error) => {
				refused.current = true;
				setRefusal({ error });
			},
		});
		placeCursors();
		views.current = view;
		return () => {
			views.current = undefined;
			session.listen(undefined);
			view.destroy();
			holder.remove();
		};
	}, [session, language]);
	return createElement(
		Fragment,
		null,
		createElement("div", { className, "data-text-editor": "", ref: parent }),
		// Its words in a boundary of their own: reading them may suspend (a catalog loading), which above the editor
		// would hide it and end its layout effects (a new editor, its undo history lost).
		createElement(Suspense, { fallback: null }, refusal === undefined ? null : createElement(RefusalLine, refusal)),
	);
}

/** A refused edit's words for people, under the editor. */
function RefusalLine({ error }: { readonly error: unknown }) {
	const errorText = useErrorText();
	return createElement(ErrorLine, { text: errorText(error) });
}

/**
 * `element`'s shadow root, made with the editor's default box: as high as its parent (`:host`, which any rule of the
 * page for the element outweighs: a class setting a height wins).
 */
function shadowOf(element: HTMLElement): ShadowRoot {
	const shadow = element.attachShadow({ mode: "open" });
	const host = new CSSStyleSheet();
	host.replaceSync(":host { display: block; height: 100%; }");
	shadow.adoptedStyleSheets = [host];
	return shadow;
}

/** The editor's name for screen readers. */
function labelled(label: string): Extension {
	return EditorView.contentAttributes.of({ "aria-label": label });
}

/** The editor's read-only state for a person who may write (`writable`) or not. */
function readOnly(writable: boolean): Extension {
	return EditorState.readOnly.of(!writable);
}

/** Applies the session's `changes` to `view`: not the person's edits, and no step of their undo history. */
function apply(view: EditorView, changes: ChangeSet): void {
	view.dispatch({ changes, annotations: [FromSession.of(true), Transaction.addToHistory.of(false)] });
}

/**
 * The agents' sessions among `cursors`, once each in order: `now` while they are the same (no render, no new names
 * hold).
 */
function sessionsOf(cursors: readonly ShownCursor[], now: readonly SessionId[]): readonly SessionId[] {
	const sessions = [...new Set(cursors.flatMap((cursor) => (cursor.kind === "agent" ? [cursor.session] : [])))].sort();
	return sessions.length === now.length && sessions.every((session, i) => session === now[i]) ? now : sessions;
}

/** Others' cursors as decorations: a selection's stretch tinted, a caret with its name (`nameOf`) above it. */
function cursorsField(nameOf: (cursor: ShownCursor) => string): StateField<DecorationSet> {
	return StateField.define<DecorationSet>({
		create: () => Decoration.none,
		update: (cursors, transaction) => {
			for (const effect of transaction.effects)
				if (effect.is(setCursors)) return decorationsOf(effect.value, nameOf);
			// The person's own edits move them until the session places them again.
			return transaction.docChanged ? cursors.map(transaction.changes) : cursors;
		},
		provide: (field) => EditorView.decorations.from(field),
	});
}

/** `cursors` as decorations, sorted as CodeMirror takes them. */
function decorationsOf(cursors: readonly ShownCursor[], nameOf: (cursor: ShownCursor) => string): DecorationSet {
	const ranges: Range<Decoration>[] = [];
	for (const cursor of cursors) {
		const colour = (cursor.client % COLOURS) + 1;
		const from = Math.min(cursor.anchor, cursor.head);
		const to = Math.max(cursor.anchor, cursor.head);
		// Classes, not style attributes: the page's CSP refuses those.
		if (to > from)
			ranges.push(Decoration.mark({ class: `pi-roam-text-tint pi-roam-text-colour-${colour}` }).range(from, to));
		ranges.push(Decoration.widget({ widget: new Caret(nameOf(cursor), colour), side: 1 }).range(cursor.head));
	}
	return Decoration.set(ranges, true);
}

/** Someone's caret: a bar in their colour (1 to `COLOURS`) with their name over it. */
class Caret extends WidgetType {
	readonly name: string;
	readonly colour: number;

	constructor(name: string, colour: number) {
		super();
		this.name = name;
		this.colour = colour;
	}

	override eq(other: Caret): boolean {
		return other.name === this.name && other.colour === this.colour;
	}

	toDOM(): HTMLElement {
		const caret = document.createElement("span");
		caret.className = `pi-roam-text-caret pi-roam-text-colour-${this.colour}`;
		caret.dataset.textCaret = this.name;
		const name = document.createElement("span");
		name.className = "pi-roam-text-caret-name";
		name.textContent = this.name;
		caret.append(name);
		return caret;
	}

	override ignoreEvent(): boolean {
		return true;
	}
}

/** The colour classes: each sets `--pi-roam-text-colour` to one of the design tokens' message senders' colours. */
const COLOUR_CLASSES = Object.fromEntries(
	Array.from({ length: COLOURS }, (_, i) => [
		`.pi-roam-text-colour-${i + 1}`,
		{ "--pi-roam-text-colour": `var(--semantic-color-text-message-sender-${i + 1})` },
	]),
);

/** Markdown's marks in the design tokens' code colours: headings and strong text bold, emphasis italic, links. */
const MARKDOWN_COLOURS = HighlightStyle.define([
	{ tag: tags.heading, fontWeight: "bold", color: "var(--semantic-color-text-code-keyword)" },
	{ tag: tags.strong, fontWeight: "bold" },
	{ tag: tags.emphasis, fontStyle: "italic" },
	{ tag: tags.strikethrough, textDecoration: "line-through" },
	{ tag: [tags.link, tags.url], color: "var(--semantic-color-text-link)" },
	{ tag: tags.monospace, color: "var(--semantic-color-text-code-string)" },
	{
		tag: [tags.processingInstruction, tags.contentSeparator, tags.list, tags.quote],
		color: "var(--semantic-color-text-code-punctuation)",
	},
	{ tag: tags.comment, color: "var(--semantic-color-text-code-comment)" },
]);

/** The editor's look: Elanor's code font and colours, the carets' names over their bars. */
const THEME: Extension = EditorView.theme({
	"&": {
		height: "100%",
		color: "var(--semantic-color-text-primary)",
		backgroundColor: "transparent",
	},
	"&.cm-focused": { outline: "none" },
	// On the content and its lines, not only the scroller: the page's own type rules reach editable elements.
	".cm-content, .cm-line": {
		fontFamily: "var(--semantic-typography-code-primary-font-family)",
		fontSize: "var(--semantic-typography-code-primary-font-size)",
		lineHeight: "var(--semantic-typography-code-primary-line-height)",
	},
	// The content fills the editor: a tap below the last line places the caret there.
	".cm-content": { caretColor: "var(--semantic-color-text-primary)", minHeight: "100%" },
	".cm-scroller": { overflow: "auto" },
	...COLOUR_CLASSES,
	".pi-roam-text-tint": { backgroundColor: "color-mix(in srgb, var(--pi-roam-text-colour) 20%, transparent)" },
	".pi-roam-text-caret": {
		position: "relative",
		borderLeft: "2px solid var(--pi-roam-text-colour)",
		marginLeft: "-1px",
		marginRight: "-1px",
	},
	".pi-roam-text-caret-name": {
		position: "absolute",
		bottom: "100%",
		left: "-2px",
		padding: "0 4px",
		borderRadius: "var(--semantic-dimension-radius-small)",
		backgroundColor: "var(--pi-roam-text-colour)",
		color: "var(--semantic-color-text-on-primary-fill)",
		fontFamily: "var(--semantic-font-family-ui)",
		fontSize: "var(--semantic-typography-ui-label-font-size)",
		lineHeight: "var(--semantic-typography-ui-label-line-height)",
		whiteSpace: "nowrap",
		pointerEvents: "none",
		userSelect: "none",
	},
});
