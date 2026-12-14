// The rows `agent-stand-in.ts` gives a session's agent thing on page stand-ins, held against a real server's (a
// `testServer` with the answer writer, `test/plugins/transcript-answer`): a subagent registered, instructed, answered and
// reporting to main (the subagents' page tests' `subagent`), then archived and restored, each step written to the
// stand-in's lists with its `register`, `report` and `archive`. Every list field by field, in the order A serves them,
// and each conversation's choice (`ConversationChoice`); only the times are the server's own (each row's
// `lastActivityAt`, its newest entry's, compared by order alone).

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, type SessionId, type Source, sessionOf, until } from "@earendil-works/p4/v1";
import type { ConversationKey, InputAuthor } from "@earendil-works/p4/v1/harness";
import {
	ConversationChoice,
	type ConversationInfo,
	type ConversationSetting,
	SessionWorkspace,
	type SubagentRow,
} from "@earendil-works/p4/v1/sessions";
import { ids, ROOT_CONVERSATION, type TestServer, testServer, thingsStore } from "@earendil-works/p4/v1/testing";
import { type AgentLists, agentLists, type Choice, reportedRow } from "./agent-stand-in.ts";
import { TranscriptAnswer } from "./plugins/transcript-answer/contract.ts";
import { asAgents } from "./sessions-server.ts";

const ANSWER = fileURLToPath(new URL("./plugins/transcript-answer/", import.meta.url));

/** Who makes the session: the test. */
const BY: Source = { kind: "plugin", plugin: ids.plugin("test.maker") };

/** A's lists and the conversations' choices, as the server serves them or as the stand-in's lists hold them. */
type Served = {
	readonly conversations: readonly ConversationInfo[];
	readonly subagents: readonly SubagentRow[];
	readonly archived: readonly SubagentRow[];
	readonly settings: readonly ConversationSetting[];
	readonly main: ConversationKey | null;
	readonly choices: readonly Choice[];
};

/** A row without its time (and its location: the session's on the server, none on stand-ins). */
const untimed = <R extends ConversationInfo>({ lastActivityAt: _at, location: _location, ...row }: R) => row;

/** Whether `rows` are in A's order: newest first, then by conversation, descending. */
function inOrder(rows: readonly ConversationInfo[]): boolean {
	return rows.every(
		(row, at) =>
			at === 0 ||
			rows[at - 1]!.lastActivityAt > row.lastActivityAt ||
			(rows[at - 1]!.lastActivityAt === row.lastActivityAt && rows[at - 1]!.conversation > row.conversation),
	);
}

/** `served` as compared: every row without its time, the conversations' choices as they are. */
function compared(served: Served) {
	return {
		conversations: served.conversations.map(untimed),
		subagents: served.subagents.map(untimed),
		archived: served.archived.map(untimed),
		settings: served.settings,
		main: served.main,
		choices: served.choices,
	};
}

describe("a session's agent thing on stand-ins, against a real server's", () => {
	let t: TestServer;
	let session: SessionId;

	before(async () => {
		t = await testServer({ plugins: [ANSWER] }, context);
		session = sessionOf(
			await t.host.root(async (ctx) => {
				const store = await thingsStore(t.host, ctx);
				return store.makeWorkspace(
					{ kind: SessionWorkspace.name, workspace: store.pi, name: "Deploy fix", input: {}, by: BY },
					ctx,
				);
			}, context),
		);
	});

	after(() => t?.close(context));

	/** A's lists and `keys`' choices once the lists pass `done`. */
	async function served(keys: readonly ConversationKey[], done: (served: Served) => boolean): Promise<Served> {
		const lists = await asAgents(
			t.host,
			session,
			async (agent, ctx) => {
				const read = () => ({
					conversations: agent.conversations.value?.rows ?? [],
					subagents: agent.subagents.value?.rows ?? [],
					archived: agent.archivedSubagents.value?.rows ?? [],
					settings: agent.settings.value?.rows ?? [],
					main: agent.main.value ?? null,
					choices: [],
				});
				const watches = await Promise.all(
					[agent.conversations, agent.subagents, agent.archivedSubagents, agent.settings].map((list) =>
						list.watch(ctx),
					),
				);
				try {
					await until(agent.conversations, () => done(read()), ctx);
					return read();
				} finally {
					await Promise.all(watches.map((watch) => watch.stop()));
				}
			},
			context,
		);
		const choices = await t.host.root(
			async (ctx) =>
				Promise.all(
					keys.map(async (conversation) => {
						const held = await ctx.get(ConversationChoice, { session, conversation });
						try {
							return { model: held.model.value, name: held.name.value, archived: held.archived.value };
						} finally {
							held.release();
						}
					}),
				),
			context,
		);
		return { ...lists, choices };
	}

	/** The stand-in's lists and `keys`' choices. */
	const standing = (lists: AgentLists, keys: readonly ConversationKey[]): Served => ({
		conversations: lists.conversations.rows,
		subagents: lists.subagents.rows,
		archived: lists.archived.rows,
		settings: lists.settings.rows,
		main: lists.main.value,
		choices: keys.map((key) => lists.choice(key)),
	});

	it("a subagent's rows and choices: registered, answered, reporting, archived, restored", async () => {
		const lists = agentLists("agent");
		const reviewer = await t.host.root(async (ctx) => {
			const writer = await ctx.get(TranscriptAnswer, { session });
			return writer.branch({}, ctx);
		}, context);
		const keys = [ROOT_CONVERSATION, reviewer];
		await asAgents(
			t.host,
			session,
			(agent, ctx) => agent.addAgent!({ conversation: reviewer, name: "reviewer" }, ctx),
			context,
		);
		lists.register(reviewer, "reviewer");
		await t.host.root(async (ctx) => {
			const writer = await ctx.get(TranscriptAnswer, { session });
			const main: InputAuthor = { kind: "conversation", conversation: ROOT_CONVERSATION, name: "main", main: true };
			await writer.input({ text: "Review the diff in auth.ts", author: main, conversation: reviewer }, ctx);
			await writer.answer({ text: "Found 3 issues in auth.ts.", conversation: reviewer }, ctx);
			const report: InputAuthor = {
				kind: "subagent",
				conversation: reviewer,
				name: "reviewer",
				outcome: "answered",
			};
			await writer.input({ text: "Found 3 issues in auth.ts.\nThe token refresh races.", author: report }, ctx);
		}, context);
		// Both reported: the subagent's answer and main's report seen.
		const working = await served(
			keys,
			({ conversations }) => conversations.length === 2 && conversations.every((row) => row.lastActivityAt > 1),
		);
		assert.ok(inOrder(working.conversations) && inOrder(working.subagents), "newest first");
		lists.report([reportedRow(ROOT_CONVERSATION, "main", 3), reportedRow(reviewer, "reviewer", 2)]);
		assert.deepEqual(compared(working), compared(standing(lists, keys)), "reporting");
		await asAgents(
			t.host,
			session,
			(agent, ctx) => agent.archiveAgent!({ conversation: reviewer, archived: true }, ctx),
			context,
		);
		lists.archive(reviewer);
		const archived = await served(keys, ({ archived }) => archived.length === 1);
		assert.deepEqual(compared(archived), compared(standing(lists, keys)), "archived");
		assert.deepEqual(
			archived.archived.map(untimed),
			working.subagents.map(untimed),
			"the subagent's row, as it was, archived",
		);
		await asAgents(
			t.host,
			session,
			(agent, ctx) => agent.archiveAgent!({ conversation: reviewer, archived: false }, ctx),
			context,
		);
		lists.archive(reviewer, false);
		const restored = await served(keys, ({ archived }) => archived.length === 0);
		assert.deepEqual(compared(restored), compared(standing(lists, keys)), "restored");
	});
});
