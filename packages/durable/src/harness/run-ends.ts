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
import { entryArgs } from "./util.ts";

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

/** One `onRunEnd` hook to call for a noted run end, with its extension and the reads the hook gets. */
type HookCall = {
	readonly note: RunEndNote;
	readonly extension: string;
	readonly observe: GenerationHooks["onRunEnd"];
	readonly handlers: object;
	readonly api: RunEndApi;
};

/** Call the `onRunEnd` hooks of each of `notes`, as `followRunEnds()` says. */
function deliver(host: RunEndsHost, notes: readonly RunEndNote[], context: Context): void {
	let settings: Settings;
	try {
		settings = host.settings();
	} catch (error) {
		host.report(error, SETTINGS, context);
		return;
	}
	// Every note's hooks are resolved before any is called: the registry is host code (a reader's `installed()` and
	// `extension()` too), so a throw ends the delivery as one report, not as an uncaught error halfway.
	let calls: HookCall[];
	try {
		const snapshot = host.snapshot();
		calls = notes.flatMap((note) => hookCalls(host, note, snapshot, settings));
	} catch (error) {
		host.report(error, REGISTRY, context);
		return;
	}
	for (const { note, extension, observe, handlers, api } of calls) {
		const { conversationId, end } = note;
		const report = (error: unknown): void =>
			host.report(error, { kind: "extension_error", extension, conversationId }, context);
		// Started now, in extension order. A throw is reported at once, before anything can abort the context; a later
		// rejection too, except once the hook's own context aborted at close, which is the hook doing as asked.
		let pending: void | Promise<void>;
		try {
			pending = observe.call(handlers, end, api, context);
		} catch (error) {
			report(error);
			continue;
		}
		void Promise.resolve(pending).catch((error: unknown) => {
			if (context.abortSignal?.aborted !== true) report(error);
		});
	}
}

/** The `onRunEnd` hooks to call for `note`, in extension order. */
function hookCalls(host: RunEndsHost, note: RunEndNote, snapshot: RegistrySnapshot, settings: Settings): HookCall[] {
	const hooks = agentHooks(selectExtensions(note.extensions, snapshot, settings), GenerationTask.definition.name);
	const calls: HookCall[] = [];
	let api: RunEndApi | undefined;
	for (const { extension, handlers } of hooks) {
		// Registered handlers are extension code: this hook may be absent.
		const observe = (handlers as Partial<GenerationHooks>).onRunEnd;
		if (typeof observe !== "function") continue;
		api ??= runEndApi(host, note.conversationId);
		calls.push({ note, extension, observe, handlers, api });
	}
	return calls;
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
			const [token, id, context] = entryArgs(args);
			const entry = await host.entry(conversationId, id, context);
			return token === undefined || entry?.kind === token.kind ? entry : undefined;
		}) as RunEndApi["entry"],
		entries: (query, limit, cursor, context) => host.entries(conversationId, query, limit, cursor, context),
	};
}
