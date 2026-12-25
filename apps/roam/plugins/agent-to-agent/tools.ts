// The agent to agent tools on a session's worker, behind code mode in the kind's namespace
// (`pi__agent_to_agent__messages`), the main conversation's only (`scope: "main"`: subagents never get them): `send`,
// `answer`, `stop` and `list`, each a call of the thing in effect's broker method (`switchedTools` checks at the call
// that it is still the nearest, with Use and its switch on); and `inbox`, one of the kind's own tools (under `manage`),
// reading or setting a session's inbox (`SessionInbox`, decided at that session). Each broker tool opens the thing in
// effect the one way: the holding's nearest of the kind, by id, for the call (`getThingWith`, which shares the
// holding's wire hold). The server decides every call; a refusal comes back in its words.

import {
	agentTool,
	bool,
	type Ctx,
	described,
	forbidden,
	idOf,
	int,
	obj,
	opt,
	type PiRoamPrincipal,
	SessionId,
	Workspace,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { ANSWER_ENTRIES_MAX } from "@earendil-works/pi-roam/v1/sessions";
import { chord } from "@earendil-works/pi-roam/v1/worker";
import { answered, defineTool, getThingWith, type Holding, ROLE_FIX } from "@earendil-works/pi-roam/v1/worker/harness";
import {
	Answers,
	Cursor,
	Inbox,
	InboxState,
	ListPage,
	Message,
	type MessagesId,
	MessagesKind,
	Sent,
} from "./contract.ts";
import { SessionInbox } from "./own.ts";

/** The namespace's one line in every request's `codemode` section. */
export const A2A_DESCRIPTION =
	"Agent to agent: message, read the answers of and stop other sessions' agents in your network, and reply to those " +
	"that wrote to you.";

/**
 * What every tool needs, on demand (`api("pi__agent_to_agent__messages")`): where a session's id comes from, and that
 * the server decides. Under code mode's 400 characters.
 */
export const A2A_INSTRUCTIONS =
	`\`session\` is a session's workspace id: from ${agentTool(MessagesKind.name, "list")} or ` +
	`${agentTool(Workspace.name, "workspaces")}. You may start with sessions in your network whose inbox is open, ` +
	"and any where your agents are Admin; each message a session sent you allows one send back. A refusal says why.";

/** Where a `session` comes from, as the tools' descriptions say it. */
const SESSION_FROM = `\`session\` from ${agentTool(MessagesKind.name, "list")}`;

/** The holding as the tools read it: its value now. */
export type Held = { readonly value: Holding | undefined | null };

/** The id of the thing of the kind in effect: the holding's nearest; refused while none is held. */
function inEffect(held: Held): MessagesId {
	const nearest = held.value?.things.get(MessagesKind.name)?.at(-1);
	const thing = nearest === undefined ? undefined : idOf(MessagesKind, nearest);
	if (thing === undefined) throw forbidden("agent-to-agent: no Agent to agent tools are in effect here");
	return thing;
}

/** The thing in effect for this call, with Use (the broker's methods). */
const using = (held: Held, ctx: Ctx<PiRoamPrincipal>) => getThingWith(MessagesKind, inEffect(held), "use", ctx);

/** The broker tools over the holding `held` (see the file's head). */
export function brokerTools(held: Held) {
	return [
		defineTool({
			name: agentTool(MessagesKind.name, "send"),
			description:
				`Sends \`message\` to another session's main agent (${SESSION_FROM}): one way, answers at once, no report. ` +
				"The message waits for that agent's run to end, or steers the run under way with `steer: true`. Answers " +
				'`{ as }`: `"message"` (it may send you one reply) or `"reply"` (a send back to a session that wrote to you).',
			parameters: obj({
				session: SessionId,
				message: Message,
				steer: opt(described(bool(), "true: into the run under way instead of after it.")),
			}),
			structuredOutputSchema: Sent,
			scope: "main",
			// Not replay safe: run again after a restart, a reply would spend a second grant. The request id (the call's
			// task) places the message once where the server sees the call twice.
			execute: async ({ session, message, steer }, api, context) => {
				const args = { session, message, call: String(api.taskId), ...(steer === undefined ? {} : { steer }) };
				return answered(await chord(async (ctx) => (await using(held, ctx)).send(args, ctx), context));
			},
		}),
		defineTool({
			name: agentTool(MessagesKind.name, "answer"),
			description:
				`Reads another session's main agent's newest final answers (${SESSION_FROM}) among its newest \`entries\` ` +
				"entries (1 by default): `{ state, answers: [{ text, at, author }] }`, oldest first, each with who sent " +
				"the input it answered.",
			parameters: obj({
				session: SessionId,
				entries: opt(described(int({ min: 1, max: ANSWER_ENTRIES_MAX }), "How many newest entries to look at.")),
			}),
			structuredOutputSchema: Answers,
			scope: "main",
			replay: "safe",
			execute: async ({ session, entries }, _api, context) =>
				answered(
					await chord(
						async (ctx) =>
							(await using(held, ctx)).answer(entries === undefined ? { session } : { session, entries }, ctx),
						context,
					),
				),
		}),
		defineTool({
			name: agentTool(MessagesKind.name, "stop"),
			description:
				`Stops another session's main agent's run (${SESSION_FROM}): whatever runs when it lands. Answers ` +
				"`{ stopped }`: false when nothing ran.",
			parameters: obj({ session: SessionId }),
			structuredOutputSchema: obj({ stopped: bool() }),
			scope: "main",
			execute: async ({ session }, _api, context) =>
				answered(await chord(async (ctx) => (await using(held, ctx)).stop({ session }, ctx), context)),
		}),
		defineTool({
			name: agentTool(MessagesKind.name, "list"),
			description:
				'Lists the sessions you may start with (`may: "start"`, `by` your network or your agents\' Admin there) ' +
				'and those you may reply to (`may: "reply"`), a page at a time: pass `next` back as `cursor` while it ' +
				"comes. Answers `{ sessions: [{ may, session, name }], next? }`.",
			parameters: obj({ cursor: opt(described(Cursor, "A page's `next`, as it came.")) }),
			structuredOutputSchema: ListPage,
			scope: "main",
			replay: "safe",
			execute: async ({ cursor }, _api, context) =>
				answered(
					await chord(
						async (ctx) => (await using(held, ctx)).list(cursor === undefined ? {} : { cursor }, ctx),
						context,
					),
				),
		}),
	];
}

/** The kind's own `inbox` tool (see the file's head). */
export function inboxTool() {
	return defineTool({
		// Its verb: the kind's own tools are named under the kind by `thingTools`.
		name: "inbox",
		description:
			`Reads a session's inbox (${SESSION_FROM} or your own), or sets it with \`inbox\` (Admin at that session): ` +
			'`"open"`, any session of its network may message it; `"replies"`, only those it wrote to. Answers ' +
			"`{ inbox, set, private }` (`set: false`: its default, `replies` while Private).",
		parameters: obj({ session: SessionId, inbox: opt(Inbox) }),
		structuredOutputSchema: InboxState,
		execute: async ({ session, inbox }, _api, context) =>
			answered(
				await chord(async (ctx) => {
					// Admitted at the session as its Settings are: present reads, Admin (Share there) sets.
					const held = await ctx.get(SessionInbox, { session });
					try {
						if (inbox === undefined) return held.inbox.value;
						const edit = withTicks(held, "edit");
						if (edit === undefined)
							throw forbidden(
								`agent-to-agent: setting session ${session}'s inbox needs Admin there (${ROLE_FIX})`,
							);
						return await edit.setInbox({ inbox }, ctx);
					} finally {
						held.release();
					}
				}, context),
			),
	});
}
