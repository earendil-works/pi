// What the subagents' page tests share (`page.test.ts`, `states.test.ts`): the coding world's session with subagents
// written into it on its worker (the test plugin `transcript-answer`) and registered on A, their archive, the hosts a
// case runs in (the session's own view, the coding app's frame) and a visibility check.

import {
	type ConversationKey,
	BACKGROUND_CONTEXT as context,
	type InputAuthor,
	type SessionId,
} from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { TranscriptAnswer } from "../../../test/plugins/transcript-answer/contract.ts";
import type { CodingWorld } from "../../coding/test/world.ts";
import { AgentStore } from "../../sessions/store.ts";
import { pathTo } from "../../things/test/test-app-page.ts";

/** The test plugin that writes answers and inputs into a session's conversations. */
export const ANSWER = "test/plugins/transcript-answer";

/** The session's main conversation: Durable's root (a case that moves it does so in its own world). */
export const MAIN = ids.conversation("1");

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
	return await w.page.server.host.root(async (ctx) => {
		const writer = await ctx.get(TranscriptAnswer, { session });
		const conversation = await writer.branch({}, ctx);
		const store = await ctx.get(AgentStore, {});
		const [row] = (await store.agents.ofSession.page({ session }, 1, ctx)).items;
		const location =
			folder === undefined ? {} : { location: { machine: row!.location!.machine, folder: ids.folder(folder) } };
		await store.addAgent({ agentThing: row!.agentThing, agent: { conversation, name, ...location } }, ctx);
		const main: InputAuthor = { kind: "conversation", conversation: MAIN, name: "main", main: true };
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
	return await w.page.server.host.root(async (ctx) => {
		const writer = await ctx.get(TranscriptAnswer, { session });
		const store = await ctx.get(AgentStore, {});
		const [row] = (await store.agents.ofSession.page({ session }, 1, ctx)).items;
		const made: ConversationKey[] = [];
		const now = Date.now();
		for (let at = 0; at < count; at++) {
			const conversation = await writer.branch({}, ctx);
			const name = `agent-${String(at + 1).padStart(2, "0")}`;
			await store.addAgent({ agentThing: row!.agentThing, agent: { conversation, name } }, ctx);
			await writer.answer({ text: `${name} answered.`, at: now - (count - at) * 60_000, conversation }, ctx);
			if (at < running) await writer.run({ conversation, running: true }, ctx);
			made.push(conversation);
		}
		return made;
	}, context);
}

/** Archives subagent `conversation` of `session` on A. */
export function archive(w: CodingWorld, session: SessionId, conversation: ConversationKey): Promise<void> {
	return w.page.server.host.root(async (ctx) => {
		const store = await ctx.get(AgentStore, {});
		const [row] = (await store.agents.ofSession.page({ session }, 1, ctx)).items;
		await store.archive({ agentThing: row!.agentThing, conversation, archived: true }, ctx);
	}, context);
}

/** Whether the element `selector` finds is shown: rendered, visible and opaque. */
export function shown(selector: string): string {
	return `document.querySelector(${JSON.stringify(selector)})?.checkVisibility({ visibilityProperty: true, opacityProperty: true }) === true`;
}

/** The host a case runs in: the session's own view, or the coding app's frame. */
export type Host = {
	readonly name: string;
	readonly root: string;
	readonly address: (w: CodingWorld, piece: string) => string;
};

export const HOSTS: readonly Host[] = [
	{
		name: "the session's own view",
		root: "[data-transcript-session]",
		address: (w, piece) => pathTo([w.pi, w.p3, w.deployFix], `${piece}?view=pi.transcript.session`),
	},
	{
		name: "the coding app's frame",
		root: "[data-coding-session]",
		address: (w, piece) => pathTo([w.pi, w.p3, w.deployFix], `${piece}?app=pi.coding.app`),
	},
];
