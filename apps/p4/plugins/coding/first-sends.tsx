// The start composer's first messages on their way (target §20): each one sent into the session its send made or tried
// again, by the page, not by the start screen. The person may leave the screen while the session is made or its files
// upload: the message still goes, and a failure comes back into the start screen's draft (the composer's).
//
// A first message waits until the session's conversation is held with Send, uploads its files there (`FilesAtSend`)
// and submits. A page hold (`FirstSendsHold`) renders its sender for the page's life; the messages are the running
// code's, per page host. The hold's end (a reload of this plugin: nothing renders the senders of the code before it)
// ends every message of that code not out yet as not sent, and one sent after it is refused so; a submit already out
// keeps its own outcome.

import { type Context, type Host, type SessionId, withAbortSignal } from "@earendil-works/p4/v1";
import { AgentConversation, type SendPart } from "@earendil-works/p4/v1/sessions";
import { useAction, useHeld, useHost } from "@earendil-works/p4/v1/web";
import { useMainConversation } from "@earendil-works/p4/v1/web/sessions";
import type { FilesAtSend } from "@earendil-works/p4/v1/web/transcript";
import { useEffect, useSyncExternalStore } from "react";

/**
 * How a first message ended: sent; not sent because its session takes no message from the reader (gone, archived, no
 * longer theirs, or held without Send); or failed with why (the session may still take it: a retry goes there).
 */
export type FirstOutcome =
	| { readonly kind: "sent" }
	| { readonly kind: "gone" }
	| { readonly kind: "failed"; readonly error: unknown };

/**
 * What a first message carries: the session it goes into, its parts (or its files still to upload, which answer them),
 * its send's context, and the words of a message the page could not send (`notSent`, in the reader's language).
 */
export type FirstAsked = {
	readonly session: SessionId;
	readonly parts: readonly SendPart[];
	readonly files: FilesAtSend | undefined;
	readonly context: Context;
	readonly notSent: string;
};

/**
 * Sends a first message on the page `host` (see the file's head), answering how it ended; the start screen it came
 * from may close meanwhile.
 */
export function sendFirst(asked: FirstAsked, host: Host): Promise<FirstOutcome> {
	const firsts = firstsOf(host);
	const { notSent } = asked;
	if (firsts.over()) return Promise.resolve({ kind: "failed", error: new Error(notSent) });
	const { promise, resolve } = Promise.withResolvers<FirstOutcome>();
	// Ends its upload and its wait for the conversation once it ended unsent (its session gone: no upload goes on into
	// it while another is made).
	const waits = new AbortController();
	let stage: FirstStage = "queued";
	// Let go once settled: the page's hold may keep the last list it rendered (React's other copy of it) until it renders
	// again, and with it this message, but never its files. No closure here reads `asked`, which would keep them too.
	let payload: FirstPayload | undefined = { parts: asked.parts, files: asked.files };
	const first: FirstMessage = {
		session: asked.session,
		payload: () => payload,
		context: withAbortSignal(waits.signal, asked.context),
		requestId: crypto.randomUUID(),
		done: (outcome) => {
			if (stage === "settled") return;
			stage = "settled";
			payload = undefined;
			if (outcome.kind !== "sent") waits.abort();
			firsts.remove(first);
			resolve(outcome);
		},
		ended: () => {
			if (stage !== "out") first.done({ kind: "failed", error: new Error(notSent) });
		},
		stage: () => stage,
		begin: () => {
			if (stage !== "queued") return false;
			stage = "begun";
			return true;
		},
		markOut: () => {
			stage = "out";
		},
	};
	firsts.add(first);
	return promise;
}

/** The senders of the first messages on their way, for the page's life (a page hold of the web facet). */
export function FirstSendsHold() {
	const firsts = firstsOf(useHost());
	const shown = useSyncExternalStore(firsts.subscribe, firsts.list);
	useEffect(() => firsts.mount(), [firsts]);
	return shown.map((first) => <FirstSend first={first} key={first.requestId} />);
}

/** What a first message sends: its parts, or its files still to upload, which answer them. */
type FirstPayload = { readonly parts: readonly SendPart[]; readonly files: FilesAtSend | undefined };

/**
 * A first message on its way: its session, what it sends (none once settled), its context (ended once it ended
 * unsent), its outcome. Once its submit is out, only the submit's own outcome settles it.
 */
type FirstMessage = {
	readonly session: SessionId;
	readonly payload: () => FirstPayload | undefined;
	readonly context: Context;
	/**
	 * Its send's request id, and its key on the page (two tries may go into one session). It only makes a retried send
	 * count once: a key, never a row's id, so a random one serves.
	 */
	readonly requestId: string;
	/** Settles it once (a later call does nothing). */
	readonly done: (outcome: FirstOutcome) => void;
	/** The hold's end: settles it as not sent unless its submit is out. */
	readonly ended: () => void;
	/** Where it is in its life (`FirstStage`). */
	readonly stage: () => FirstStage;
	/** Moves it from queued to begun, answering whether it did: a remount of its sender never begins it again. */
	readonly begin: () => boolean;
	/** Marks its submit as out: from then only the submit's outcome settles it. */
	readonly markOut: () => void;
};

/**
 * A first message's life, only forward: queued (its sender not mounted yet), begun (its files uploading or its
 * conversation awaited), out (its submit sent: only its outcome settles it), settled (one settled while its files
 * uploaded never goes).
 */
type FirstStage = "queued" | "begun" | "out" | "settled";

/** The running code's first messages on one page host (see the file's head). */
type Firsts = {
	readonly list: () => readonly FirstMessage[];
	readonly subscribe: (changed: () => void) => () => void;
	readonly add: (first: FirstMessage) => void;
	readonly remove: (first: FirstMessage) => void;
	/** Whether the hold ended (nothing renders the senders any more). */
	readonly over: () => boolean;
	/** The hold mounted until the returned call. */
	readonly mount: () => () => void;
};

/** The running code's first messages, by page host: made again by new code after a reload of the plugin. */
const made = new WeakMap<Host, Firsts>();

/** The first messages of page host `host` (one per host and running code). */
function firstsOf(host: Host): Firsts {
	let firsts = made.get(host);
	if (firsts === undefined) {
		firsts = madeFirsts();
		made.set(host, firsts);
	}
	return firsts;
}

const NONE: readonly FirstMessage[] = [];

/** A host's first messages (see `Firsts`). */
function madeFirsts(): Firsts {
	let list = NONE;
	let mounted = 0;
	let over = false;
	const listeners = new Set<() => void>();
	const set = (next: readonly FirstMessage[]) => {
		list = next;
		for (const changed of listeners) changed();
	};
	return {
		list: () => list,
		subscribe: (changed) => {
			listeners.add(changed);
			return () => listeners.delete(changed);
		},
		add: (first) => set([...list, first]),
		remove: (first) => set(list.filter((each) => each !== first)),
		over: () => over,
		mount: () => {
			mounted++;
			return () => {
				mounted--;
				// A remount of the same code (StrictMode's replay) mounts again in the same commit: only a hold gone for good
				// ends the messages.
				queueMicrotask(() => {
					if (mounted > 0 || over) return;
					over = true;
					for (const first of list) first.ended();
				});
			};
		},
	};
}

/** The conversation's hold reads nothing: whether the reader may send there. */
const NO_READ = [] as const;

/**
 * Sends `first` as the session's first input once its conversation is held with Send; the session's agent thing or
 * its conversation refused, or held without Send, ends it as gone; either failed ends it with why (the composer gives
 * the message back).
 */
function FirstSend({ first }: { readonly first: FirstMessage }) {
	// The new session's main conversation, once A answers it.
	const main = useMainConversation(first.session);
	const feed = useHeld(
		AgentConversation,
		main.kind === "ready" ? { session: first.session, conversation: main.main } : undefined,
		NO_READ,
	);
	const sender = feed.kind === "ready" ? feed.held.can.send : undefined;
	// Its submit's call keeps the conversation held until it answers.
	const { overlap } = useAction(feed.kind === "ready" ? feed.held : undefined);
	// The session takes no message from the reader, or the words of a hold that failed (neither: the message can go, or
	// it still waits for A or the conversation).
	const gone =
		main.kind === "unavailable" || feed.kind === "unavailable" || (feed.kind === "ready" && sender === undefined);
	const failed = main.kind === "failed" ? main.error : feed.kind === "failed" ? feed.error : undefined;
	useEffect(() => {
		// A submit out is settled by its own outcome alone.
		if (first.stage() === "out") return;
		if (gone) first.done({ kind: "gone" });
		else if (failed !== undefined) first.done({ kind: "failed", error: new Error(failed) });
	}, [gone, failed, first]);
	const conversation = main.kind === "ready" ? main.main : undefined;
	useEffect(() => {
		if (sender === undefined || conversation === undefined || !first.begin()) return;
		const go = async () => {
			const { session, context } = first;
			const payload = first.payload();
			// Settled before its sender began (gone, or the hold's end).
			if (payload === undefined) return;
			// Its files upload where the session's conversation works, then the message goes with them.
			const parts =
				payload.files === undefined
					? payload.parts
					: await payload.files.upload({ workspace: session, session, conversation }, context);
			// Settled meanwhile (gone or failed while the files uploaded): its message is back in the draft.
			if (first.stage() === "settled") return;
			first.markOut();
			// The first input of a new conversation starts its run, steering or not; out, nothing of the send's ends it.
			const result = await overlap((ctx) =>
				sender.submit({ parts: [...parts], whenBusy: "steer", requestId: first.requestId }, ctx),
			);
			if (result.kind === "failed") return first.done({ kind: "failed", error: new Error(result.error) });
			first.done({ kind: "sent" });
		};
		go().catch((error: unknown) => first.done({ kind: "failed", error }));
	}, [sender, conversation, first, overlap]);
	return null;
}
