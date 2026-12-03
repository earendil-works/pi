// The transcript plugin's contract for web facets (target §18, §19; `/v1/web` re-exports it): the page components'
// tokens (`Transcript`, the rows only; `SessionComposer`, the composer wired to send and stop; `Composer`, the field),
// so an app swaps each alone; and the transcript's two extension points: entry renderers (`entryRenderer`, another
// plugin's entry kind drawn by its own component, its data typed by Durable's `defineEntry`, never checked) and tool
// cards (`toolCard`, a tool's card, with the call's types the card reads). One entry per entry kind and per tool name:
// the first by plugin name wins, a second is reported. Tokens, types and registrations only: the base bundle carries
// this file; the components behind the tokens are the transcript plugin's web facet's (`web.tsx`).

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
import type { ComponentType, ReactNode } from "react";
import { collect } from "../things/collect.ts";
import type { ImageReference } from "./contract.ts";

/**
 * What a transcript shows and reports: a session's conversation, and `onShown`, called with the newest answer's time
 * (its model message's) whenever a newer answer than the last reported has been on screen with the page visible.
 */
export type TranscriptProps = {
	readonly session: string;
	readonly conversation: ConversationKey;
	readonly onShown?: (answeredAt: number) => void;
};

/** A conversation's transcript: the rows only, with tool cards and entry renderers (the transcript plugin's). */
export const Transcript = defineComponent<TranscriptProps>("transcript.transcript");

/** What the session's composer takes: the conversation it writes to. */
export type SessionComposerProps = { readonly session: string; readonly conversation: ConversationKey };

/** The composer wired to the conversation's `submit` and `abort`; nothing for a reader without Send. */
export const SessionComposer = defineComponent<SessionComposerProps>("transcript.session-composer");

/**
 * What the composer's field takes: the key its draft is kept under for the page's life, `send` (a refusal comes back
 * with its reason above the field, the text with it), `stop` while the agent works for a holder with Stop, and a
 * footer below the field.
 */
export type ComposerProps = {
	readonly draft: string;
	readonly send: (text: string, ctx: Context) => Promise<void>;
	readonly stop?: (ctx: Context) => Promise<void>;
	readonly footer?: ReactNode;
};

/** The composer's field, on Elanor's `Composer`. */
export const Composer = defineComponent<ComposerProps>("transcript.composer");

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
