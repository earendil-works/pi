// What the subagents' page tests share (`page.test.ts`, `states.test.ts`): the coding world's session with subagents
// written into it on its worker (the test plugin `transcript-answer`) and registered on A, their archive, the hosts a
// case runs in (the session's own view, the coding app's frame) and a visibility check.

import { BACKGROUND_CONTEXT as context, type SessionId, until } from "@earendil-works/p4/v1";
import type { ConversationKey, InputAuthor } from "@earendil-works/p4/v1/harness";
import { ids, ROOT_CONVERSATION } from "@earendil-works/p4/v1/testing";
import type { CodingWorld } from "../../../test/coding-world.ts";
import { pathTo } from "../../../test/page-tools.ts";
import { TranscriptAnswer } from "../../../test/plugins/transcript-answer/contract.ts";
import { asAgents } from "../../../test/sessions-server.ts";
/** The test plugin that writes answers and inputs into a session's conversations. */
export const ANSWER = "test/plugins/transcript-answer";

/**
 * Makes subagent `name` of `session`: a conversation on its worker, named on A (working in `folder` on the session's
 * machine when given), its answer and its report to main.
 */
export async function subagent(
	w: CodingWorld,
	session: SessionId,
	name: string,
	folder?: string,
): Promise<ConversationKey> {
	const { host } = w.page.server;
	return await host.root(async (ctx) => {
		const writer = await ctx.get(TranscriptAnswer, { session });
		const conversation = await writer.branch({}, ctx);
		await asAgents(
			host,
			session,
			async (agent, actx) => {
				const machine = (await until(agent.location, () => true, actx))?.machine;
				const location =
					folder === undefined ? {} : { location: { machine: machine!, folder: ids.folder(folder) } };
				await agent.addAgent!({ conversation, name, ...location }, actx);
			},
			ctx,
		);
		const main: InputAuthor = { kind: "conversation", conversation: ROOT_CONVERSATION, name: "main", main: true };
		await writer.input({ text: "Review the diff in auth.ts", author: main, conversation }, ctx);
		await writer.answer({ text: "Found 3 issues in auth.ts.", conversation }, ctx);
		const report: InputAuthor = { kind: "subagent", conversation, name, outcome: "answered" };
		await writer.input({ text: "Found 3 issues in auth.ts.\nThe token refresh races.", author: report }, ctx);
		return conversation;
	}, context);
}

/**
 * Makes `count` subagents of `session`, `agent-01` on, each answered a minute after the one before (`agent-01` the
 * oldest, the newest just now), the first `running` of them with a run under way; their conversations in that order.
 */
export async function crowd(
	w: CodingWorld,
	session: SessionId,
	count: number,
	running: number,
): Promise<readonly ConversationKey[]> {
	const { host } = w.page.server;
	return await host.root(async (ctx) => {
		const writer = await ctx.get(TranscriptAnswer, { session });
		const made: ConversationKey[] = [];
		const now = Date.now();
		for (let at = 0; at < count; at++) {
			const conversation = await writer.branch({}, ctx);
			const name = `agent-${String(at + 1).padStart(2, "0")}`;
			await asAgents(host, session, (agent, actx) => agent.addAgent!({ conversation, name }, actx), ctx);
			await writer.answer({ text: `${name} answered.`, at: now - (count - at) * 60_000, conversation }, ctx);
			if (at < running) await writer.run({ conversation, running: true }, ctx);
			made.push(conversation);
		}
		return made;
	}, context);
}

/** Archives subagent `conversation` of `session` on A. */
export function archive(w: CodingWorld, session: SessionId, conversation: ConversationKey): Promise<void> {
	return asAgents(
		w.page.server.host,
		session,
		async (agent, ctx) => {
			await agent.archiveAgent!({ conversation, archived: true }, ctx);
		},
		context,
	);
}

/** Whether the element `selector` finds is shown: rendered, visible and opaque. */
export function shown(selector: string): string {
	return `document.querySelector(${JSON.stringify(selector)})?.checkVisibility({ visibilityProperty: true, opacityProperty: true }) === true`;
}

/**
 * A host a case runs in: the session's own view, or the coding app's frame; `header` where its header (the subagent's
 * breadcrumb) is, in the view; the coding app's frame has none (the window's title bar names no screen: the way back
 * to main is the subagents bar, the rail and Back).
 */
export type Host = {
	readonly name: string;
	readonly root: string;
	readonly header: string | undefined;
	/** Whether it shows the session with an area (tabs): a subagent's row, chip and sender line open its tab there. */
	readonly area: boolean;
	readonly address: (w: CodingWorld, piece: string) => string;
};

export const HOSTS: readonly Host[] = [
	{
		name: "the session's own view",
		root: "[data-transcript-session]",
		header: "[data-transcript-session]",
		area: false,
		address: (w, piece) => pathTo([w.pi, w.p3, w.deployFix], `${piece}?view=pi.transcript.session`),
	},
	{
		name: "the coding app's frame",
		root: "[data-coding-session]",
		header: undefined,
		area: true,
		address: (w, piece) => pathTo([w.pi, w.p3, w.deployFix], `${piece}?app=pi.coding.app`),
	},
];

/**
 * A page expression: subagent `conversation` shown in `host`, under its breadcrumb where the host has a header, else at
 * its address (the coding app's frame).
 */
export function onSubagent(host: Host, conversation: ConversationKey): string {
	return host.header === undefined
		? `location.pathname.endsWith("/-/~c/${conversation}")`
		: shown(`${host.header} [data-subagent-title="${conversation}"]`);
}

/** A page expression: the main conversation shown in `host`, no breadcrumb where it has a header, else its address. */
export function onMain(host: Host): string {
	return host.header === undefined
		? `!location.pathname.includes("~c")`
		: `document.querySelector("${host.header} [data-subagent-title]") === null`;
}
