// `SessionControl` served on a session's worker (target §6, "Inputs from server code"): what the server's code does
// to a session for others, for the server alone, which decided whom it acts for. `send` places an input through the
// harness's one way to start work, so a page's send, a webhook's news or another session's agent's message waits for
// the harness as a person's message does and carries its author's sender block. `answer` reads a conversation's newest
// final answers without starting anything; `stop` is a person's Stop of a run under way (`stopRunning`), so the
// subagents' reports and the people's composers see it as one. Every call is refused once the session's work ended.

import {
	type Admission,
	type Admit,
	AssistantEntry,
	allow,
	type Context,
	constant,
	deny,
	epochOf,
	type FacetHost,
	forbidden,
	invalid,
	type P4Principal,
	until,
} from "@earendil-works/p4/v1";
import { type ConversationKey, conversationId, type DrawnEntry, type InputAuthor } from "@earendil-works/p4/v1/harness";
import { type Conversation, LiveDoc } from "@earendil-works/p4/v1/worker";
import { type OpenHarness, SessionHarness, SessionSettings } from "@earendil-works/p4/v1/worker/harness";
import type { EntryRecord } from "@earendil-works/pi-durable";
import { type ControlAnswer, SessionControl } from "./contract.ts";
import { stopRunning } from "./stop.ts";

/** Serves `SessionControl` on a session's worker `host`. */
export function serveSessionControl(host: FacetHost<P4Principal>): void {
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
			/** Conversation `asked`, else the main one the settings name once they are known; refused where there is none. */
			const keyOf = async (asked: ConversationKey | undefined, ctx: Context): Promise<ConversationKey> => {
				if (asked !== undefined) return asked;
				const known = await until(settings, (value) => value !== undefined, ctx);
				if (known === null || known === undefined) throw invalid("args", "sessions: no session's settings here");
				if (!known.known || known.ended) throw ended();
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
						const page = await tx.scanEntries({ conversationId: found.id, order: "descending" }, entries ?? 1);
						const answers = page.items.flatMap((entry) => finalAnswer(entry)).reverse();
						return { state: live.run === undefined ? "idle" : "working", answers } as const;
					}, ctx);
				},
				stop: async ({ conversation }, ctx) => {
					const opened = await open(ctx);
					const key = await keyOf(conversation, ctx);
					const found = await conversationOf(opened, key, ctx);
					// Nothing runs: nothing to wait for (an idle worker's parts may still be loading).
					if ((await opened.durable.snapshot(LiveDoc, found.id, ctx))?.run === undefined)
						return { stopped: false };
					// Durable's abort resumes the whole harness: every part ready first, or another conversation's work
					// would run without its tools.
					await opened.ready(ctx);
					refuseClosing(opened);
					return { stopped: await stopRunning(opened, key, ctx) };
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
	if (open.closing) throw ended();
}

/** The refusal of a call after the session's work ended. */
function ended() {
	return forbidden("sessions: this session's work ended");
}

const SERVER: Admission<Record<string, never>> = allow({});

const NOT_SERVER: Admission<never> = deny("sessions: a session's control takes the server only");

/** `SessionControl`'s admission: the server, which decided whom it acts for; never a person or a worker. */
const serverOnly: Admit<typeof SessionControl, P4Principal> = (_params, principal) =>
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

/**
 * `entry` as a final answer (`[]` for anything else): an assistant message that ended its run with words (no tool
 * call after it; thinking alone is no answer), its words verbatim and when it was written.
 */
function finalAnswer(entry: EntryRecord): ControlAnswer["answers"] {
	if (!AssistantEntry.is(entry)) return [];
	const message = entry.model?.[0];
	if (message?.role !== "assistant" || message.stopReason !== "stop") return [];
	const text = message.content.flatMap((part) => (part.type === "text" ? [part.text] : [])).join("");
	return text.trim() === "" ? [] : [{ text, at: epochOf(message.timestamp) }];
}
