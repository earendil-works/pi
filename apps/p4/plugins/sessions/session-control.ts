// `SessionControl` served on a session's worker (target §6, "Inputs from server code"): what the server's code does to a
// session for others, for the server alone, which decided whom it acts for. `send` places an input through the
// harness's one way to start work, so a page's send, a webhook's news or another session's agent's message waits for
// the harness as a person's message does, carries its author's sender block, and is refused once the session's work
// ended. `answer` reads a conversation's newest final answers without starting anything; `stop` is a person's Stop
// (`stopConversation`), so the subagents' reports and the people's composers see it as one.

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
import { stopConversation } from "./stop.ts";

/** Serves `SessionControl` on a session's worker `host`. */
export function serveSessionControl(host: FacetHost<P4Principal>): void {
	host.serve(
		SessionControl,
		(_params, _principal, _admitted, self) => {
			const harness = self.registry(SessionHarness);
			const settings = self.registry(SessionSettings);
			// The harness may still be opening (a worker this call just started): the call waits for it.
			const open = async (ctx: Context): Promise<OpenHarness> =>
				(await until(harness, (value) => value !== undefined, ctx))!;
			/** Conversation `key` of the session as Durable has it; refused for a key of none. */
			const conversationOf = async (
				opened: OpenHarness,
				key: ConversationKey,
				ctx: Context,
			): Promise<Conversation> => {
				const found = await opened.durable.conversation(conversationId(key), ctx);
				if (found === undefined) throw invalid("args", `sessions: no conversation ${key} here`);
				return found;
			};
			/** The main conversation the settings name, once they are known; refused where there is none. */
			const mainOf = async (ctx: Context): Promise<ConversationKey> => {
				const known = await until(settings, (value) => value !== undefined, ctx);
				if (known === null || known === undefined) throw invalid("args", "sessions: no session's settings here");
				if (!known.known) throw forbidden("sessions: this session's work ended");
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
				answer: async ({ conversation, entries }, ctx) => {
					const opened = await open(ctx);
					const found = await conversationOf(opened, conversation ?? (await mainOf(ctx)), ctx);
					const working = (await opened.durable.snapshot(LiveDoc, found.id, ctx))?.run !== undefined;
					const page = await found.entries({ order: "descending" }, entries ?? 1, undefined, ctx);
					const answers = page.items.flatMap((entry) => finalAnswer(entry)).reverse();
					return { state: working ? "working" : "idle", answers };
				},
				stop: async ({ conversation }, ctx) => {
					const opened = await open(ctx);
					const key = conversation ?? (await mainOf(ctx));
					const found = await conversationOf(opened, key, ctx);
					// Nothing runs: no Stop to count, and no abort's commit (it would enable scheduling for nothing).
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
