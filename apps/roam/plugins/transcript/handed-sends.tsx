// Sends handed over into a session (`HandOver`, target §18): a new-session screen's message, handed by its composer to
// the session its send made, goes on from the page as that session's main conversation's first message, whatever
// shows. The new session opens at once: the message shows in its transcript while on its way (`useHandedSends`), its
// files upload into the session's uploads folder at the same time as its worker starts, and the session's composer
// sends what the person writes meanwhile after it (`handedOut`).
//
// A handed send waits until the session's main conversation is known (the session's own hold, from the server); from
// then on it belongs to that conversation's draft: its held files go over into that draft's uploads (`adopt`), where
// their progress and any failure are that draft's own (its notice, its Retry), and a failure puts the message back
// there. A send ended before its conversation is known (the session gone, its hold failed) goes back to the composer it
// came from. It is submitted once its conversation is held with Send and its files landed.
//
// The sends are the running code's, per page host; a page hold (`HandedSendsHold`) renders their senders for the page's
// life. The hold's end (a reload of this plugin: nothing renders the senders of the code before it) ends every send of
// that code not out yet as not sent, and one handed over after it is refused so; a submit already out keeps its own
// outcome.

import { awaitWithContext, type Context, type Host, type PersonId, type SessionId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import type { MentionWhere } from "@earendil-works/pi-roam/v1/mentions";
import { AgentConversation } from "@earendil-works/pi-roam/v1/sessions";
import { useAction, useHeld, useHost, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useMainConversation } from "@earendil-works/pi-roam/v1/web/sessions";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Attachers, type PartsReport } from "./attachers.tsx";
import { isUpload, type Message, toParts } from "./chips.tsx";
import type { SendHow } from "./contract.web.ts";
import { conversationDraft, type DraftStore, draftStoreOf } from "./draft.ts";
import { messages } from "./messages.ts";
import { type Deferred, draftUploadsOf } from "./uploads.ts";

/**
 * What a composer hands over (`handOver`): the reader, the session the send made, the message as the composer held it
 * and how it goes, its held files (none: it holds none), and where it goes back while its conversation isn't known (the
 * composer's draft and the send's number there).
 */
export type HandedAsked = {
	readonly person: PersonId;
	readonly session: SessionId;
	readonly message: Message;
	readonly how: SendHow;
	readonly files: Deferred | undefined;
	readonly source: DraftStore;
	readonly sent: number;
};

/** A handed send as a transcript shows it: its key, its message, and the draft it belongs to (its upload's progress). */
export type HandedShown = {
	readonly id: string;
	readonly message: Message;
	readonly person: PersonId;
	readonly draft: string;
};

/** How a handed send's row shows it: its message, and whether its files are still on their way. */
export type HandedRowState = { readonly message: Message; readonly uploading: boolean };

/** Hands `asked` over to the page `host` (see the file's head): from here on its outcome is the page's. */
export function handOver(asked: HandedAsked, host: Host, notSent: string): void {
	const sends = sendsOf(host);
	const send = new HandedSend(asked, host, sends, notSent);
	if (sends.over()) send.fail(notSent);
	else sends.add(send);
}

/**
 * The messages handed into session `session`'s `conversation` still on their way, in the order they were handed over
 * (one array while they stay); none while `conversation` isn't known.
 */
export function useHandedSends(session: SessionId, conversation: ConversationKey | undefined): readonly HandedShown[] {
	const sends = sendsOf(useHost());
	const previous = useRef(NO_SHOWN);
	return useSyncExternalStore(sends.subscribe, () => {
		const shown = sends.list().flatMap((send) => {
			const at = send.shown();
			return at !== undefined && send.asked.session === session && at.conversation === conversation
				? [at.shown]
				: [];
		});
		const before = previous.current;
		// The array before while it holds the same sends: a change of another send's row renders no transcript.
		if (shown.length === before.length && shown.every((each, at) => each === before[at])) return before;
		previous.current = shown;
		return shown;
	});
}

/** Handed send `id` as its row shows it (`HandedRowState`); `undefined` once it settled. */
export function useHandedRow(id: string): HandedRowState | undefined {
	const sends = sendsOf(useHost());
	return useSyncExternalStore(sends.subscribe, () =>
		sends
			.list()
			.find((send) => send.id === id)
			?.row(),
	);
}

/**
 * Resolves once every message handed into session `session` before now (its `conversation`, or not known yet) settled
 * (its submit answered): a send of the session's composer goes after them. `context`'s end ends the wait.
 */
export async function handedOut(
	host: Host,
	session: SessionId,
	conversation: ConversationKey,
	context: Context,
): Promise<void> {
	const before = sendsOf(host)
		.list()
		.filter((send) => send.asked.session === session && send.goesTo(conversation));
	for (const send of before) await awaitWithContext(send.out, context);
}

/** The senders of the sends handed over, for the page's life (a page hold of the web facet). */
export function HandedSendsHold() {
	const sends = sendsOf(useHost());
	const list = useSyncExternalStore(sends.subscribe, sends.list);
	useEffect(() => sends.mount(), [sends]);
	return list.map((send) => <HandedSender key={send.id} send={send} />);
}

/**
 * How a handed send's files went: landed (the message with their mentions, or with none), failed in the conversation's
 * draft (the message back there with their chips, which say why), or refused there (nothing attaches: the message
 * back without them, with why).
 */
type Landed =
	| { readonly kind: "landed"; readonly message: Message }
	| { readonly kind: "failed"; readonly message: Message }
	| { readonly kind: "refused"; readonly message: Message; readonly why: string };

/**
 * Where a handed send is, only forward: waiting (its conversation not known), in its conversation (see `InConversation`),
 * out (its submit sent: only its outcome settles it; still shown until it answers), settled.
 */
type Stage =
	| { readonly kind: "waiting" }
	| ({ readonly kind: "in" } & InConversation)
	| ({ readonly kind: "out" } & InConversation)
	| { readonly kind: "settled" };

/** A handed send in its conversation: the draft it belongs to (`target`, by key `draft`), its number there, its row. */
type InConversation = {
	readonly conversation: ConversationKey;
	readonly target: DraftStore;
	readonly draft: string;
	readonly number: number;
	readonly shown: HandedShown;
};

const WAITING: Stage = { kind: "waiting" };

const SETTLED: Stage = { kind: "settled" };

/** One handed send (see the file's head). */
class HandedSend {
	/** Its key on the page and its submit's request id: a retried send counts once. */
	readonly id = crypto.randomUUID();
	/** What was handed over but its files (`#held`). */
	readonly asked: Omit<HandedAsked, "files">;
	/**
	 * Resolves once it settled (its submit answered, or its message back): what a later send of its conversation waits
	 * for, so the two never race for the worker.
	 */
	readonly out: Promise<void>;
	readonly #host: Host;
	readonly #sends: Sends;
	readonly #notSent: string;
	readonly #landed = Promise.withResolvers<Landed>();
	readonly #out: () => void;
	#stage: Stage = WAITING;
	/** Where its files are: none, still the composer's (`held`), or handed into its conversation's draft. */
	#files: "none" | "held" | "handed";
	/**
	 * Its held files, let go once it settled: the page's hold may keep the last list it rendered (React's other copy of
	 * it) until it renders again, and with it this send, never its files.
	 */
	#held: Deferred | undefined;
	#begun = false;
	/** How its row shows it: one object while it stays. */
	#row: HandedRowState;

	constructor({ files, ...asked }: HandedAsked, host: Host, sends: Sends, notSent: string) {
		this.asked = asked;
		this.#held = files;
		this.#host = host;
		this.#sends = sends;
		this.#notSent = notSent;
		this.#files = files === undefined ? "none" : "held";
		this.#row = { message: asked.message, uploading: files !== undefined };
		const { promise, resolve } = Promise.withResolvers<void>();
		this.out = promise;
		this.#out = resolve;
	}

	/** Its conversation and how its transcript shows it, from when it is in one until it settled. */
	shown(): { readonly conversation: ConversationKey; readonly shown: HandedShown } | undefined {
		const stage = this.#stage;
		return stage.kind === "in" || stage.kind === "out"
			? { conversation: stage.conversation, shown: stage.shown }
			: undefined;
	}

	/** How its row shows it (see `HandedRowState`). */
	row(): HandedRowState {
		return this.#row;
	}

	/** Whether it goes into `conversation`, not settled yet: in it (out or not), or its conversation not known yet. */
	goesTo(conversation: ConversationKey): boolean {
		const stage = this.#stage;
		return (
			stage.kind === "waiting" ||
			((stage.kind === "in" || stage.kind === "out") && stage.conversation === conversation)
		);
	}

	/** Whether its held files wait for the `attach` parts at its conversation (rendered by its sender). */
	needsParts(): boolean {
		return this.#stage.kind === "in" && this.#files === "held";
	}

	/** Its session's main conversation is `conversation`: from here on the send is that conversation's draft's. */
	enter(conversation: ConversationKey): void {
		if (this.#stage.kind !== "waiting") return;
		const { person, session, message } = this.asked;
		const draft = conversationDraft(session, conversation);
		const target = draftStoreOf(this.#host, person, draft);
		const shown: HandedShown = { id: this.id, message, person, draft };
		this.#stage = { kind: "in", conversation, target, draft, number: target.handedIn(), shown };
		if (this.#files === "none") this.#landed.resolve({ kind: "landed", message });
		this.#sends.changed();
	}

	/** How the `attach` parts at its conversation attach: its held files go over into that conversation's draft. */
	attach(report: Exclude<PartsReport, { readonly kind: "loading" }>): void {
		const stage = this.#stage;
		if (stage.kind !== "in" || this.#files !== "held") return;
		this.#files = "handed";
		const files = this.#held!.handOver();
		const { message, person } = this.asked;
		if (report.kind === "none") {
			this.#landed.resolve({ kind: "refused", message: message.filter((each) => !isUpload(each)), why: report.why });
			return;
		}
		const uploads = draftUploadsOf(this.#host, person, stage.draft, stage.target);
		void uploads.adopt(message, files, report).then((landed) => {
			this.#landed.resolve(landed === undefined ? { kind: "failed", message } : { kind: "landed", message: landed });
			this.#row = { ...this.#row, uploading: false };
			this.#sends.changed();
		});
		this.#sends.changed();
	}

	/** Moves it to sending, answering whether it did: a remount of its sender never begins it again. */
	begin(): boolean {
		if (this.#stage.kind !== "in" || this.#begun) return false;
		this.#begun = true;
		return true;
	}

	/** Its message once its files landed, or how they failed (see `Landed`). */
	landed(): Promise<Landed> {
		return this.#landed.promise;
	}

	/**
	 * Marks its submit as out, answering the draft a refused submit goes back to and the send's number there; `undefined`
	 * once it settled meanwhile (its message back already).
	 */
	markOut(): { readonly target: DraftStore; readonly number: number } | undefined {
		const stage = this.#stage;
		if (stage.kind !== "in") return undefined;
		this.#stage = { ...stage, kind: "out" };
		return { target: stage.target, number: stage.number };
	}

	/** Its submit answered, or it settled otherwise: it leaves the page. */
	settle(): void {
		if (this.#stage.kind === "settled") return;
		this.#stage = SETTLED;
		this.#held = undefined;
		this.#out();
		this.#sends.remove(this);
	}

	/**
	 * Ends it unsent with `why`, unless its submit is out: back into the composer it came from while its conversation
	 * isn't known, else into its conversation's draft once its files settled there (a file under way lands first).
	 */
	fail(why: string): void {
		const stage = this.#stage;
		if (stage.kind === "out" || stage.kind === "settled") return;
		const held = this.#held;
		this.settle();
		if (stage.kind === "waiting" || this.#files === "held") {
			held?.back();
			this.asked.source.refused(this.asked.message, why, this.asked.sent);
			return;
		}
		void this.#landed.promise.then((landed) => putBack(landed, stage.target, stage.number, why));
	}

	/** The hold's end: settles it as not sent unless its submit is out. */
	ended(): void {
		this.fail(this.#notSent);
	}
}

/**
 * Puts a handed send's message back into its conversation's draft `target` as its send `number`, with `why` (a failed
 * file's own notice says why: none then).
 */
function putBack(landed: Landed, target: DraftStore, number: number, why: string): void {
	if (landed.kind === "failed") target.returned(landed.message, number);
	else target.refused(landed.message, landed.kind === "refused" ? landed.why : why, number);
}

/** The running code's handed sends on one page host (see the file's head). */
type Sends = {
	readonly list: () => readonly HandedSend[];
	readonly subscribe: (changed: () => void) => () => void;
	readonly add: (send: HandedSend) => void;
	readonly remove: (send: HandedSend) => void;
	/** One of the sends changed how it shows: the list's readers read it again. */
	readonly changed: () => void;
	/** Whether the hold ended (nothing renders the senders any more). */
	readonly over: () => boolean;
	/** The hold mounted until the returned call. */
	readonly mount: () => () => void;
};

/** The running code's handed sends, by page host: made again by new code after a reload of the plugin. */
const made = new WeakMap<Host, Sends>();

/** The handed sends of page host `host` (one per host and running code). */
function sendsOf(host: Host): Sends {
	let sends = made.get(host);
	if (sends === undefined) {
		sends = madeSends();
		made.set(host, sends);
	}
	return sends;
}

const NONE: readonly HandedSend[] = [];

const NO_SHOWN: readonly HandedShown[] = [];

/** A host's handed sends (see `Sends`). */
function madeSends(): Sends {
	let list = NONE;
	let mounted = 0;
	let over = false;
	const listeners = new Set<() => void>();
	const set = (next: readonly HandedSend[]) => {
		list = next;
		for (const changed of listeners) changed();
	};
	return {
		list: () => list,
		subscribe: (changed) => {
			listeners.add(changed);
			return () => listeners.delete(changed);
		},
		add: (send) => set([...list, send]),
		remove: (send) => set(list.filter((each) => each !== send)),
		// A new array: the readers compare the list by identity.
		changed: () => set([...list]),
		over: () => over,
		mount: () => {
			mounted++;
			return () => {
				mounted--;
				// A remount of the same code (StrictMode's replay) mounts again in the same commit: only a hold gone for good
				// ends the sends.
				queueMicrotask(() => {
					if (mounted > 0 || over) return;
					over = true;
					for (const send of list) send.ended();
				});
			};
		},
	};
}

/** The conversation's hold reads nothing: whether the reader may send there. */
const NO_READ = [] as const;

/**
 * Sends `send` once its session's main conversation is known, its files landed and the conversation is held with Send;
 * the session's agent thing or its conversation refused, or held without Send, ends it as not sent; either failed ends
 * it with why.
 */
function HandedSender({ send }: { readonly send: HandedSend }) {
	const { t } = useMessages(messages);
	const { session } = send.asked;
	const main = useMainConversation(session);
	const conversation = main.kind === "ready" ? main.main : undefined;
	useEffect(() => {
		if (conversation !== undefined) send.enter(conversation);
	}, [send, conversation]);
	const feed = useHeld(AgentConversation, conversation === undefined ? undefined : { session, conversation }, NO_READ);
	const sender = feed.kind === "ready" ? feed.held.can.send : undefined;
	// Its submit's call keeps the conversation held until it answers.
	const { overlap } = useAction(feed.kind === "ready" ? feed.held : undefined);
	const gone =
		main.kind === "unavailable" || feed.kind === "unavailable" || (feed.kind === "ready" && sender === undefined);
	const failed = main.kind === "failed" ? main.error : feed.kind === "failed" ? feed.error : undefined;
	const notSent = t("handedNotSent");
	useEffect(() => {
		if (gone) send.fail(notSent);
		else if (failed !== undefined) send.fail(failed);
	}, [gone, failed, send, notSent]);
	useEffect(() => {
		if (sender === undefined || !send.begin()) return;
		const go = async () => {
			const landed = await send.landed();
			const out = send.markOut();
			// Settled meanwhile (gone, failed, the hold's end): its message is back already.
			if (out === undefined) return;
			if (landed.kind !== "landed") {
				send.settle();
				return putBack(landed, out.target, out.number, notSent);
			}
			const { whenBusy, to } = send.asked.how;
			// The first input of a new conversation starts its run; out, nothing of the send's ends it.
			const result = await overlap((ctx) =>
				sender.submit({ parts: toParts(landed.message), whenBusy, to, requestId: send.id }, ctx),
			);
			send.settle();
			if (result.kind === "failed") out.target.refused(landed.message, result.error, out.number);
		};
		go().catch((error: unknown) => send.fail(error instanceof Error ? error.message : notSent));
	}, [sender, send, overlap, notSent]);
	return conversation === undefined ? null : <HandedFiles conversation={conversation} send={send} />;
}

/**
 * The `attach` parts at `send`'s conversation while its held files wait for them: the first report that knows hands
 * them over into that conversation's draft (`HandedSend.attach`).
 */
function HandedFiles({ send, conversation }: { readonly send: HandedSend; readonly conversation: ConversationKey }) {
	const { session } = send.asked;
	const where = useMemo<MentionWhere>(() => ({ workspace: session, session, conversation }), [session, conversation]);
	const [report, onReport] = useState<PartsReport>();
	useEffect(() => {
		if (report !== undefined && report.kind !== "loading") send.attach(report);
	}, [report, send]);
	const needs = useSyncExternalStore(sendsOf(useHost()).subscribe, () => send.needsParts());
	return needs ? <Attachers onReport={onReport} where={where} /> : null;
}
