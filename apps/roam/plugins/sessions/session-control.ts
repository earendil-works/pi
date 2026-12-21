// `SessionControl` served on a session's worker (target §6, "Inputs from server code"): what the server's code does
// to a session for others, for the server alone, which decided whom it acts for. `send` places an input through the
// harness's one way to start work, so a page's send, a webhook's news or another session's agent's message waits for
// the harness as a person's message does and carries its author's sender block. `answer` reads a conversation's newest
// final answers, each with the author of the input it followed, without starting anything; `stop` is a person's Stop
// when a run is under way (`stopConversation`), so the subagents' reports and the people's composers see it as one.
// Every call is refused once the session's work ended.

import type { EntryRecord } from "@earendil-works/pi-durable";
import {
	type Admission,
	type Admit,
	AssistantEntry,
	allow,
	type Context,
	constant,
	deny,
	type EpochMs,
	epochOf,
	type FacetHost,
	invalid,
	type PiRoamPrincipal,
	ResetEntry,
	until,
} from "@earendil-works/pi-roam/v1";
import {
	type ConversationKey,
	conversationId,
	type DrawnEntry,
	type InputAuthor,
	inputAuthor,
} from "@earendil-works/pi-roam/v1/harness";
import { type Conversation, LiveDoc } from "@earendil-works/pi-roam/v1/worker";
import { type OpenHarness, SessionHarness, SessionSettings } from "@earendil-works/pi-roam/v1/worker/harness";
import { SessionControl } from "./contract.ts";
import { stopConversation, workEnded } from "./stop.ts";

/** Serves `SessionControl` on a session's worker `host`. */
export function serveSessionControl(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		SessionControl,
		(_params, _principal, _admitted, self) => {
			const harness = self.registry(SessionHarness);
			const settings = self.registry(SessionSettings);
			// The harness may still be opening (a worker this call just started): the call waits for it.
			const open = async (ctx: Context): Promise<OpenHarness> => {
				const opened = (await until(harness, (value) => value !== undefined, ctx))!;
				refuseClosing(opened);
				return opened;
			};
			/** Conversation `asked`, else the main one the settings name once known; refused where there is none. */
			const keyOf = async (asked: ConversationKey | undefined, ctx: Context): Promise<ConversationKey> => {
				if (asked !== undefined) return asked;
				const known = await until(settings, (value) => value !== undefined, ctx);
				if (known === null || known === undefined) throw invalid("args", "sessions: no session's settings here");
				if (!known.known || known.ended) throw workEnded();
				return known.main;
			};
			return {
				send: async ({ conversation, text, author, entry, requestId, whenBusy }, ctx) => {
					const input = {
						text,
						// By its author: two plugins' own ids never take each other's place.
						requestId: `inputs:${authorKey(author)}:${requestId}`,
						author,
						...(whenBusy === undefined ? {} : { whenBusy }),
					};
					// Cast: the entry's data came through the schema's `unknown`, which is JSON on the wire.
					await (await open(ctx)).submit(
						conversation,
						entry === undefined ? input : { ...input, entry: entry as DrawnEntry },
						ctx,
					);
					return null;
				},
				// The run and the entries read in one commit: never a state and a transcript that weren't there together.
				answer: async ({ conversation, entries }, ctx) => {
					const found = await conversationOf(await open(ctx), await keyOf(conversation, ctx), ctx);
					return found.commit(async (tx) => {
						const live = await tx.doc(LiveDoc, found.id);
						const query = { conversationId: found.id, order: "descending" } as const;
						const page = await tx.scanEntries(query, entries ?? 1);
						const answers = withAuthors(page.items);
						// An answer older than every input read: the input it followed is further back.
						if (answers.unmatched.length > 0) {
							const author = await authorBefore(
								(cursor) => tx.scanEntries(query, AUTHOR_PAGE, cursor),
								page.next,
							);
							for (const answer of answers.unmatched) answer.author = author;
						}
						return { state: live.run === undefined ? "idle" : "working", answers: answers.all } as const;
					}, ctx);
				},
				stop: async ({ conversation }, ctx) => {
					const opened = await open(ctx);
					const key = await keyOf(conversation, ctx);
					const found = await conversationOf(opened, key, ctx);
					// Nothing runs: nothing to stop or wait for (an idle worker's parts may still be loading). Else a Stop,
					// which stops whatever runs when it lands.
					if ((await opened.durable.snapshot(LiveDoc, found.id, ctx))?.run === undefined)
						return { stopped: false };
					await stopConversation(opened, key, ctx);
					return { stopped: true };
				},
			};
		},
		{ admit: serverOnly },
	);
}

/** Conversation `key` of the session as `open`'s Durable has it; refused for a key of none. */
async function conversationOf(open: OpenHarness, key: ConversationKey, ctx: Context): Promise<Conversation> {
	const found = await open.durable.conversation(conversationId(key), ctx);
	if (found === undefined) throw invalid("args", `sessions: no conversation ${key} here`);
	return found;
}

/** Refuses a call once `open`'s harness is closing: the session's work ended, its Durable takes nothing more. */
function refuseClosing(open: OpenHarness): void {
	if (open.closing) throw workEnded();
}

const SERVER: Admission<Record<string, never>> = allow({});

const NOT_SERVER: Admission<never> = deny("sessions: a session's control takes the server only");

/** `SessionControl`'s admission: the server, which decided whom it acts for; never a person or a worker. */
const serverOnly: Admit<typeof SessionControl, PiRoamPrincipal> = (_params, principal) =>
	constant(principal.kind === "server" ? SERVER : NOT_SERVER);

/** Who sent an input, as its request ids are scoped: the person, the session, the conversation or the plugin. */
function authorKey(author: InputAuthor): string {
	switch (author.kind) {
		case "person":
			return `person:${author.person}`;
		case "agent":
			return `agent:${author.session}`;
		case "subagent":
		case "conversation":
			return `conversation:${author.conversation}`;
		case "plugin":
			return `plugin:${author.plugin}`;
	}
}

/** One final answer `answer` reads, its author filled in once the input it followed is found. */
type Answer = { text: string; at: EpochMs; author: InputAuthor | null };

/**
 * The final answers among `newestFirst` (entries newest first), oldest first, each with the author of the newest input
 * before it among them; `unmatched` those older than every input there (their author still `null`).
 */
function withAuthors(newestFirst: readonly EntryRecord[]): { all: Answer[]; unmatched: Answer[] } {
	const all: Answer[] = [];
	let waiting: Answer[] = [];
	for (const entry of newestFirst) {
		const input = inputOf(entry);
		if (input !== undefined) {
			for (const answer of waiting) answer.author = input.author;
			waiting = [];
			continue;
		}
		const answer = finalAnswer(entry);
		if (answer === undefined) continue;
		all.push(answer);
		waiting.push(answer);
	}
	return { all: all.reverse(), unmatched: waiting };
}

/**
 * `entry` as an input: one the harness placed, with its author, or any other user message of the model's (Durable's own
 * `pi.user`, a request's settlement notice), which names none (`null`); `undefined` for any other entry, a context reset
 * among them. An answer follows the newest input before it, whoever sent it.
 */
function inputOf(entry: EntryRecord): { readonly author: InputAuthor | null } | undefined {
	const author = inputAuthor(entry);
	if (author !== undefined) return { author };
	return !ResetEntry.is(entry) && entry.model?.[0]?.role === "user" ? NO_AUTHOR : undefined;
}

const NO_AUTHOR = { author: null } as const;

/** How many entries a step of `authorBefore`'s walk reads. */
const AUTHOR_PAGE = 50;

/**
 * The author of the newest input in the pages `scan` reads from `cursor` on (newest first); `null`: that input names
 * none, or there is none before the conversation's start (`cursor` undefined: nothing left to read).
 */
async function authorBefore<C>(
	scan: (cursor: C) => Promise<{ readonly items: readonly EntryRecord[]; readonly next?: C }>,
	cursor: C | undefined,
): Promise<InputAuthor | null> {
	for (let at = cursor; at !== undefined; ) {
		const page = await scan(at);
		for (const entry of page.items) {
			const input = inputOf(entry);
			if (input !== undefined) return input.author;
		}
		at = page.next;
	}
	return null;
}

/**
 * `entry` as a final answer (`undefined` for anything else): an assistant message that ended its run with words (no
 * tool call after it; thinking alone is no answer), its words verbatim and when it was written; no author yet.
 */
function finalAnswer(entry: EntryRecord): Answer | undefined {
	if (!AssistantEntry.is(entry)) return undefined;
	const message = entry.model?.[0];
	if (message?.role !== "assistant" || message.stopReason !== "stop") return undefined;
	const text = message.content.flatMap((part) => (part.type === "text" ? [part.text] : [])).join("");
	return text.trim() === "" ? undefined : { text, at: epochOf(message.timestamp), author: null };
}
