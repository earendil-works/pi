// The transcript plugin's contract for web facets (target §18, §19; `/v1/web` re-exports it): the page components'
// tokens (`Transcript`, the rows only; `SessionComposer`, the composer wired to send and stop; `Composer`, the field),
// so an app swaps each alone; and the transcript's two extension points: entry renderers (`entryRenderer`, another
// plugin's entry kind drawn by its own component, its data typed by Durable's `defineEntry`, never checked) and tool
// cards (`toolCard`, a tool's card, with the call's types the card reads). One entry per entry kind and per tool name:
// the first by plugin name wins, a second is reported. Experiment (roam-tabs): what `@` suggests besides people
// (`MentionSources`), each pick sent as a reference tag (`references.ts`) that a sent message shows as a pill again. Tokens, types and registrations only: the base bundle carries
// this file; the components behind the tokens are the transcript plugin's web facet's (`web.tsx`).

import type { ImageReference } from "@earendil-works/p4/v1";
import {
	type Context,
	type ConversationKey,
	defineRegistry,
	type Entry,
	type FacetSelf,
	type JsonObject,
	type JsonValue,
	type MessageData,
	type TableItem,
} from "@earendil-works/p4/v1";
import { defineComponent, type EntryRecord } from "@earendil-works/p4/v1/web";
import type { ComponentType, ReactNode, Ref } from "react";
import { collect } from "../things/collect.ts";
import type { ReferenceKind } from "./references.ts";

/**
 * What a transcript shows and reports: a session's conversation, and `onShown`, called with the newest answer's time
 * (its model message's) whenever a newer answer than the last reported has been on screen with the page visible. With
 * `onQuote`, each answer has a Quote action that hands its Markdown to the host (which quotes it into its composer
 * through `ComposerHandle.quote`, in the press's handler).
 */
export type TranscriptProps = {
	readonly session: string;
	readonly conversation: ConversationKey;
	readonly onShown?: (answeredAt: number) => void;
	readonly onQuote?: (quote: Quote) => void;
};

/** A conversation's transcript: the rows only, with tool cards and entry renderers (the transcript plugin's). */
export const Transcript = defineComponent<TranscriptProps>("transcript.transcript");

/**
 * What the session's composer takes: the conversation it writes to, and `ref`, which receives the composer's handle
 * (to quote into it).
 */
export type SessionComposerProps = {
	readonly session: string;
	readonly conversation: ConversationKey;
	readonly ref?: Ref<ComposerHandle> | undefined;
};

/**
 * The composer wired to the conversation's `submit` and `abort`, with the model and thinking pickers of the session's
 * agent in its footer (a holder of Configure picks; anyone else sees them disabled); nothing for a reader without
 * Send.
 */
export const SessionComposer = defineComponent<SessionComposerProps>("transcript.session-composer");

/**
 * What the composer is placed with. Layout for the placing view (p3's notes): the field fills its place. Set
 * `--transcript-composer-hang: 1` (inherited) on a place with room at its sides: the field then hangs out of it by its
 * text inset (Elanor's `--composer-text-inset`), so its text lines up with the content around it; unset (0), it stays
 * inside. Attributes for the placing view's own rules: `data-composer` on the panel, `data-composer-field` on the
 * field (the frame around the text and its buttons) and `data-composer-footer` on the row below it.
 */
export type ComposerProps = {
	/**
	 * The draft's key, chosen by the placing view: a conversation's (`<session>/<conversation>`) or a key of its own
	 * (a new-session screen's). The draft is per person and device, and a page load keeps it.
	 */
	readonly draft: string;
	/** The workspace whose people (and, in a session, its agent) `@` suggests. */
	readonly workspace: string;
	/**
	 * Sends the message's text. The field empties at once; a rejected send comes back before what was written since
	 * (several in the order they were sent), with the reason above the field. Until it settles the message lives only
	 * in the page (a page load before then loses it). Read at send time: a new function each render is fine.
	 */
	readonly send: (text: string, context: Context) => Promise<unknown>;
	/**
	 * Given while the agent works and the person may stop it: Stop replaces Send while the field is empty, and Escape
	 * stops then (not while something is written). Read when pressed, as `send`.
	 */
	readonly stop?: ((context: Context) => Promise<unknown>) | undefined;
	/**
	 * A send of this draft started elsewhere (a new session's first message, written on a new-session screen). If it is
	 * refused, its text comes back into the field (chips were sent as text) with the reason. Taken once per `sent`.
	 */
	readonly sending?: { readonly text: string; readonly sent: Promise<unknown> } | undefined;
	/**
	 * An event notice from the placing view (a refused model pick), shown above the field before the draft's notices;
	 * its × and the next send call `onClose`. Keep the same object while it shows: a new one renders the composer's
	 * root again.
	 */
	readonly notice?: { readonly text: string; readonly onClose: () => void } | undefined;
	/**
	 * Items for the row below the field that are not sent (model pickers, figures). Memoize it: a new element renders
	 * the composer's root again.
	 */
	readonly footer?: ReactNode;
	/** Receives this composer's own handle (not another composer's of the same draft), to quote into it. */
	readonly ref?: Ref<ComposerHandle> | undefined;
};

/** What a placing view can do with the composer it placed. */
export type ComposerHandle = {
	/**
	 * Inserts `quote` at the caret (at the end if the text never had one) and focuses the text after it, also on a
	 * touch screen, as the person asked to reply. Call it in the press's handler: iOS raises the keyboard only for a
	 * focus made there.
	 */
	readonly quote: (quote: Quote) => void;
};

/** What a placing view quotes into the composer (`ComposerHandle.quote`). */
export type Quote =
	/** Markdown quoted in the text (a selection, its code fenced; a note): on its own line, then a new paragraph. */
	| { readonly kind: "text"; readonly markdown: string }
	/**
	 * A whole answer, named by `key`: in the text when short (the composer's rule), else as a quote chip, once per
	 * `key`.
	 */
	| { readonly kind: "answer"; readonly key: string; readonly markdown: string };

/**
 * The composer (see `ComposerProps`), on Elanor's `Composer`: words and chips (mentions, long pastes, quoted answers)
 * in one field.
 */
export const Composer = defineComponent<ComposerProps>("transcript.composer");

/**
 * Who sent a message that is not the reader's: a person (`name` `undefined` for one a transcript doesn't know: another
 * plugin's message without a renderer), a subagent with what its message is, or another agent (another session's agent
 * by its session's name; the session's own, which a transcript names no further: a `pi.user` input is Durable's own).
 * Ramiz's, p3 c6fedb0e8.
 */
export type MessageSender =
	| { readonly kind: "person"; readonly name: string | undefined }
	| {
			readonly kind: "subagent";
			readonly name: string;
			/** Its report, or the report of its failure. */
			readonly intent: "answered" | "failed";
	  }
	| { readonly kind: "agent"; readonly title: string | undefined };

/** What `SenderLine` is placed with, in a `Message.Bubble` before its pictures and text. */
export type SenderLineProps = { readonly sender: MessageSender };

/**
 * Who sent a message that is not the reader's (`Message.Sender`): a person's name; a robot as tall as the letters, then
 * an agent's name. The transcript's own rows place it first in every message not the reader's, from the input entry's
 * author; a token, so every transcript draws senders alike.
 */
export const SenderLine = defineComponent<SenderLineProps>("transcript.sender-line");

/** What an entry renderer gets: the entry, its data typed by its entry kind, and where it is. */
export type EntryRendererProps<D extends JsonValue> = {
	readonly entry: EntryRecord & { readonly data: D };
	readonly session: string;
	readonly conversation: ConversationKey;
};

/** One entry kind's renderer, as `EntryRenderers` keeps it. */
export type EntryRendererEntry = {
	readonly kind: string;
	readonly Render: ComponentType<EntryRendererProps<JsonValue>>;
};

/** Every entry kind's renderer, by kind (the first by plugin name wins a kind; a second is reported). */
export const EntryRenderers = defineRegistry<
	readonly EntryRendererEntry[],
	ReadonlyMap<string, TableItem<EntryRendererEntry>>
>("transcript.entry-renderers", { version: 1 });

/**
 * Draws the entries of `entry`'s kind with `Render` in every transcript (its data typed by the kind, never checked).
 */
export function entryRenderer<D extends JsonValue>(
	self: FacetSelf,
	entry: Entry<D>,
	Render: ComponentType<EntryRendererProps<D>>,
): void {
	// A renderer is picked by its entry's kind, which types its data (Durable's `defineEntry<D>`): the registry keeps it
	// erased.
	collect(self, EntryRenderers, [{ kind: entry.kind, Render: Render as EntryRendererEntry["Render"] }]);
}

/** A tool call's state: live from Durable's slots, then from its result entry. */
export type CallStatus = "pending" | "running" | "parked" | "done" | "error" | "interrupted" | "cancelled";

/** A call's arguments: whole, or only a cut text (a settled script keeps its nested calls' arguments cut). */
export type CardArgs =
	| { readonly kind: "object"; readonly value: JsonObject }
	| { readonly kind: "cut"; readonly text: string };

/** What `describe`, `running` and `failure` get, for a call and for a script's nested call alike. */
export type CardCall = {
	readonly name: string;
	readonly args: CardArgs;
	readonly status: CallStatus;
	/** The session workspace's id: `useThing(Kind, call.session, id)` in a card. */
	readonly session: string;
};

/** An image a call's result shows: a reference, its bytes loaded when drawn. */
export type ShownImage = ImageReference;

/** A diagnostic a tool recorded (Durable's): its severity, text and code. */
export type ToolDiagnostic = {
	readonly severity: "info" | "warn" | "error";
	readonly message: string;
	readonly code?: string;
};

/** A script's nested call, as its card shows it. */
export type NestedCall = CardCall & {
	readonly id: string;
	readonly depth: number;
	readonly output?: string;
	readonly error?: string;
	readonly durationMs?: number;
};

/** A model's tool call as its card gets it. */
export type ToolCall = CardCall & {
	readonly id: string;
	/** Its slot sleeps: a hook's `sleep`, a durable wait. */
	readonly parked?: true;
	/** Running output, then the result's text. */
	readonly output: string;
	/** Live `details()`, then the result's. */
	readonly details?: JsonValue;
	readonly images: readonly ShownImage[];
	readonly diagnostics: readonly ToolDiagnostic[];
	/** A script's nested calls. */
	readonly calls?: readonly NestedCall[];
	readonly durationMs?: number;
};

/** A card's words for a call: what kind of action, its verb and its object. */
export type Label = {
	readonly kind: "command" | "search" | "read" | "edit" | "script" | "agent" | "file" | "tool";
	readonly verb: MessageData;
	readonly object?: string;
};

/** A tool's card in the transcript: its words, its result and its detail, each optional. */
export type ToolCard = {
	describe?(call: CardCall): { label: Label; description?: string };
	running?(call: CardCall): Label;
	/** A short word: "exit 1". */
	failure?(call: CardCall): string | undefined;
	/** "Wrote 2 notes". */
	summary?(count: number): { message: MessageData; count: number };
	hasResult?(call: ToolCall): "after" | "inline" | false;
	Result?: ComponentType<{ call: ToolCall; inline: boolean }>;
	Detail?: ComponentType<{ call: ToolCall }>;
	/** When a script calls it. */
	CallInput?: ComponentType<{ call: NestedCall }>;
	CallDetail?: ComponentType<{ call: NestedCall }>;
};

/** One tool's card, as `ToolCards` keeps it. */
export type ToolCardEntry = { readonly tool: string; readonly card: ToolCard };

/** Every tool's card, by tool name (the first by plugin name wins a name; a second is reported). */
export const ToolCards = defineRegistry<readonly ToolCardEntry[], ReadonlyMap<string, TableItem<ToolCardEntry>>>(
	"transcript.tool-cards",
	{ version: 1 },
);

/** Gives tool `tool`'s calls the card `card` in every transcript. */
export function toolCard(self: FacetSelf, tool: string, card: ToolCard): void {
	collect(self, ToolCards, [{ tool, card }]);
}

export {
	parseReference,
	type Reference,
	type ReferenceKind,
	type ReferencePart,
	referenceLabel,
	referenceParts,
	referenceTag,
} from "./references.ts";

/**
 * One thing `@` suggests besides people: its pill's words (`label`, with `hint` beside it in the list) and the tag the
 * message carries in its place, what the agent reads (`referenceTag`).
 */
export type MentionItem = {
	readonly key: string;
	readonly kind: ReferenceKind;
	readonly label: string;
	readonly hint?: string | undefined;
	readonly tag: string;
};

/**
 * What a mention source is rendered with while `@` is typed: the workspace the composer is in (a session's id, or the
 * workspace a new session starts in), what was typed after `@`, and where it reports its items for it (each source
 * filters by `query` itself; a new report replaces the last).
 */
export type MentionSourceProps = {
	readonly workspace: string;
	readonly query: string;
	readonly onItems: (items: readonly MentionItem[]) => void;
};

/** A group of things `@` suggests, offered by a plugin: its heading in the list and the component that finds them. */
export type MentionSource = {
	readonly key: string;
	readonly title: MessageData;
	readonly Source: ComponentType<MentionSourceProps>;
};

/** The groups `@` suggests besides people, from every plugin that contributes some, in plugin order. */
export const MentionSources = defineRegistry<readonly MentionSource[], readonly MentionSource[]>(
	"transcript.mention-sources",
	{ version: 1 },
);
