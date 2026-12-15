// Run ends: the commit that ends a run notes how it ended, and once that commit is published the Harness hands the end
// to the `onRunEnd` hooks of the extensions its conversation selected (spec §8.8). Nothing is stored for it: the call is
// made by the process that published the commit, or by none.

import { type Context, withAbortSignal, withoutAbortSignal } from "@earendil-works/chord/context";
import { copyJson } from "@earendil-works/chord/json";
import type { Models } from "@earendil-works/pi-ai";
import type { Transaction } from "../session/transaction.ts";
import type {
	ConversationId,
	Cursor,
	DocumentReader,
	EntryId,
	EntryQuery,
	EntryRecord,
	Page,
	ReportInfo,
	Tx,
} from "../types.ts";
import { AgentDoc, agentHooks, selectExtensions } from "./agent.ts";
import { GenerationTask } from "./generation.ts";
import type { AgentState, GenerationHooks, RegistrySnapshot, RunEnd, RunEndApi, Settings } from "./types.ts";

/** What the Harness reads and reports through, for the hooks and their `RunEndApi`. */
export type RunEndsHost = {
	/** Committed document reads. */
	readonly documents: DocumentReader;
	/** A committed entry visible from a conversation. */
	entry(conversationId: ConversationId, id: EntryId, context: Context): Promise<EntryRecord | undefined>;
	/** A page of a conversation's committed raw history. */
	entries(
		conversationId: ConversationId,
		query: Omit<EntryQuery, "conversationId">,
		limit: number,
		cursor: Cursor | undefined,
		context: Context,
	): Promise<Page<EntryRecord, Cursor>>;
	/** The registry's current snapshot; a host callback, so it may throw. */
	snapshot(): RegistrySnapshot;
	/** The current resolved settings; a host callback, so it may throw. */
	settings(): Settings;
	models(): Models;
	now(): number;
	report(error: unknown, info: ReportInfo, context?: Context): void;
	/** Follow what stored commits noted (`Session.followNotes()`). */
	followNotes(listener: (notes: readonly unknown[]) => void): () => void;
	/** Called when close begins (`Session.subscribeClose()`). */
	subscribeClose(listener: () => void): () => void;
};

/** What the commit that ends a run notes: the end, and the conversation's stored extension selection then. */
type RunEndNote = {
	readonly conversationId: ConversationId;
	readonly end: RunEnd;
	readonly extensions: AgentState["extensions"];
};

/**
 * Note in the commit that ends a run how it ended, with the extensions its conversation selects as of that commit; the
 * Harness calls their `onRunEnd` hooks once the commit is published (`RunEnds`).
 */
export async function noteRunEnd(tx: Tx, conversationId: ConversationId, end: RunEnd): Promise<void> {
	const { extensions } = await tx.doc(AgentDoc, conversationId);
	// The draft is revoked when the commit's callback settles; the note outlives it.
	const selected = extensions === undefined ? undefined : (copyJson(extensions) as AgentState["extensions"]);
	transaction(tx).note({ conversationId, end, extensions: selected } satisfies RunEndNote);
}

/** The newest entry visible from `conversationId`, the commit's own appends included (`Transaction.tail()`). */
export function conversationTail(tx: Tx, conversationId: ConversationId): Promise<EntryId | undefined> {
	return transaction(tx).tail(conversationId);
}

/** Every `Tx` a commit callback gets is its Session's `Transaction`; its internal parts are the Harness's to use. */
function transaction(tx: Tx): Transaction {
	return tx as Transaction;
}

const REGISTRY: ReportInfo = { kind: "host_error", callback: "registry" };
const SETTINGS: ReportInfo = { kind: "host_error", callback: "settings" };

/**
 * Deliver run ends for the Harness behind `host`: for the ends a published commit noted, one microtask later, call the
 * `onRunEnd` hooks of the extensions each conversation selected, resolved against the registry and settings then, in
 * extension order, each started at once and never awaited. They get `context`, the Harness's own, aborted when close
 * begins.
 */
export function followRunEnds(host: RunEndsHost, context: Context): void {
	const closing = new AbortController();
	const hookContext = withAbortSignal(closing.signal, withoutAbortSignal(context));
	host.subscribeClose(() => closing.abort());
	// The only notes are the Harness's own run ends (`noteRunEnd()`).
	host.followNotes((notes) => queueMicrotask(() => deliver(host, notes as readonly RunEndNote[], hookContext)));
}

/** Call the `onRunEnd` hooks of each of `notes`, as `followRunEnds()` says. */
function deliver(host: RunEndsHost, notes: readonly RunEndNote[], context: Context): void {
	let snapshot: RegistrySnapshot;
	let settings: Settings;
	try {
		snapshot = host.snapshot();
	} catch (error) {
		host.report(error, REGISTRY, context);
		return;
	}
	try {
		settings = host.settings();
	} catch (error) {
		host.report(error, SETTINGS, context);
		return;
	}
	for (const { conversationId, end, extensions } of notes) {
		const hooks = agentHooks(selectExtensions(extensions, snapshot, settings), GenerationTask.definition.name);
		if (hooks.length === 0) continue;
		const api = runEndApi(host, conversationId);
		for (const { extension, handlers } of hooks) {
			// Registered handlers are extension code: this hook may be absent.
			const observe = (handlers as Partial<GenerationHooks>).onRunEnd;
			if (typeof observe !== "function") continue;
			// Started now, in extension order; a throw and a rejection alike are reported.
			void (async () => observe.call(handlers, end, api, context))().catch((error: unknown) =>
				host.report(error, { kind: "extension_error", extension, conversationId }, context),
			);
		}
	}
}

/** The committed reads of `conversationId` an `onRunEnd` hook gets. */
function runEndApi(host: RunEndsHost, conversationId: ConversationId): RunEndApi {
	const documents = host.documents;
	return {
		conversationId,
		get models() {
			return host.models();
		},
		now: () => host.now(),
		snapshot: documents.snapshot.bind(documents),
		snapshotAsOf: documents.snapshotAsOf.bind(documents),
		entry: (async (...args: readonly unknown[]) => {
			const [token, id, context] =
				args.length === 2
					? [undefined, args[0] as EntryId, args[1] as Context]
					: [args[0] as { readonly kind: string }, args[1] as EntryId, args[2] as Context];
			const entry = await host.entry(conversationId, id, context);
			return token === undefined || entry?.kind === token.kind ? entry : undefined;
		}) as RunEndApi["entry"],
		entries: (query, limit, cursor, context) => host.entries(conversationId, query, limit, cursor, context),
	};
}
