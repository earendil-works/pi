// The rows `agent-stand-in.ts` gives a session's agent thing on page stand-ins, held against a real server's (a
// `testServer` with the answer writer, `test/plugins/transcript-answer`): a subagent registered, instructed, answered and
// reporting to main (the subagents' page tests' `subagent`), then archived. Field by field, in the order A serves them;
// only the times are the server's own (each row's `lastActivityAt`, its newest entry's, compared by order alone).

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, type SessionId, type Source, sessionOf, until } from "@earendil-works/p4/v1";
import type { ConversationKey, InputAuthor, Location } from "@earendil-works/p4/v1/harness";
import { type ConversationInfo, type ConversationSetting, SessionWorkspace } from "@earendil-works/p4/v1/sessions";
import { ids, ROOT_CONVERSATION, type TestServer, testServer, thingsStore } from "@earendil-works/p4/v1/testing";
import { nameSetting, reportedRow } from "./agent-stand-in.ts";
import { TranscriptAnswer } from "./plugins/transcript-answer/contract.ts";
import { asAgents } from "./sessions-server.ts";

const ANSWER = fileURLToPath(new URL("./plugins/transcript-answer/", import.meta.url));

/** Who makes the session: the test. */
const BY: Source = { kind: "plugin", plugin: ids.plugin("test.maker") };

/** A's lists as the server serves them. */
type Served = {
	readonly conversations: readonly ConversationInfo[];
	readonly archived: readonly ConversationInfo[];
	readonly settings: readonly ConversationSetting[];
	readonly main: ConversationKey | null;
};

/** A row without its time: what the stand-in's rows are compared by. */
const untimed = ({ lastActivityAt: _at, ...row }: ConversationInfo) => row;

/** Whether `rows` are in A's order: newest first, then by conversation, descending. */
function inOrder(rows: readonly ConversationInfo[]): boolean {
	return rows.every(
		(row, at) =>
			at === 0 ||
			rows[at - 1]!.lastActivityAt > row.lastActivityAt ||
			(rows[at - 1]!.lastActivityAt === row.lastActivityAt && rows[at - 1]!.conversation > row.conversation),
	);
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

	/** A's lists once each passes its check. */
	function served(done: {
		readonly conversations: (rows: readonly ConversationInfo[]) => boolean;
		readonly archived: (rows: readonly ConversationInfo[]) => boolean;
	}): Promise<Served> {
		return asAgents(
			t.host,
			session,
			async (agent, ctx) => ({
				conversations: (
					await until(agent.conversations, (list) => list !== undefined && done.conversations(list.rows), ctx)
				).rows,
				archived: (
					await until(agent.archivedConversations, (list) => list !== undefined && done.archived(list.rows), ctx)
				).rows,
				settings: (await until(agent.settings, (list) => list !== undefined, ctx)).rows,
				main: await until(agent.main, () => true, ctx),
			}),
			context,
		);
	}

	it("a subagent's rows: registered, answered, reporting, then archived", async () => {
		const reviewer = await t.host.root(async (ctx) => {
			const writer = await ctx.get(TranscriptAnswer, { session });
			const conversation = await writer.branch({}, ctx);
			await asAgents(
				t.host,
				session,
				(agent, actx) => agent.addAgent!({ conversation, name: "reviewer" }, actx),
				ctx,
			);
			const main: InputAuthor = { kind: "conversation", conversation: ROOT_CONVERSATION, name: "main", main: true };
			await writer.input({ text: "Review the diff in auth.ts", author: main, conversation }, ctx);
			await writer.answer({ text: "Found 3 issues in auth.ts.", conversation }, ctx);
			const report: InputAuthor = { kind: "subagent", conversation, name: "reviewer", outcome: "answered" };
			await writer.input({ text: "Found 3 issues in auth.ts.\nThe token refresh races.", author: report }, ctx);
			return conversation;
		}, context);
		// Both reported: the subagent's answer and main's report seen.
		const working = await served({
			conversations: (rows) => rows.length === 2 && rows.every((row) => row.lastActivityAt > 1),
			archived: () => true,
		});
		// The session's location, which every conversation works in (none on stand-ins).
		const location: Location | null = working.conversations[0]!.location;
		assert.ok(inOrder(working.conversations), "newest first");
		assert.deepEqual(
			working.conversations.map(untimed),
			[reportedRow(ROOT_CONVERSATION, "main", 0, location), reportedRow(reviewer, "reviewer", 0, location)].map(
				untimed,
			),
			"main (its report the newest), then the subagent",
		);
		assert.deepEqual(working.archived, [], "none archived");
		assert.deepEqual(working.settings, [nameSetting(reviewer, "reviewer")], "its name, its one choice");
		assert.equal(working.main, ROOT_CONVERSATION, "main stays");
		await asAgents(
			t.host,
			session,
			(agent, ctx) => agent.archiveAgent!({ conversation: reviewer, archived: true }, ctx),
			context,
		);
		const archived = await served({
			conversations: (rows) => rows.length === 1,
			archived: (rows) => rows.length === 1,
		});
		assert.deepEqual(
			archived.conversations.map(untimed),
			[reportedRow(ROOT_CONVERSATION, "main", 0, location)].map(untimed),
			"main alone",
		);
		assert.deepEqual(
			archived.archived,
			working.conversations.filter((row) => row.conversation === reviewer),
			"the subagent's row, as it was, archived",
		);
		assert.deepEqual(archived.settings, [nameSetting(reviewer, "reviewer")], "its name kept");
	});
});
