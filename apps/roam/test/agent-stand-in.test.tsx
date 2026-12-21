// What `agent-stand-in.ts` serves for a session's agent thing on page stand-ins, held against what a real server's A
// serves (a `testServer` with the answer writer, `test/plugins/transcript-answer`): each A held before the changes, the
// same writes to both (two subagents registered, the one with the smaller key answering first, so activity orders them
// before their keys, then both instructed, answered and reporting to main, both archived, one restored, then main moved
// to a new conversation), and at each step every list in its order, the main conversation and each conversation's
// choice (`ConversationChoice`) compared as served. The times are the writes' own, one sequence for both, the two
// answers in one millisecond (a tie, broken by conversation); a row working where the session does says none, as on
// stand-ins.

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type PiRoamPrincipal,
	type Reference,
	type SessionId,
	type Source,
	sessionOf,
	until,
} from "@earendil-works/pi-roam/v1";
import type { ConversationKey, InputAuthor, Location } from "@earendil-works/pi-roam/v1/harness";
import {
	AgentKind,
	ConversationChoice,
	type ConversationInfo,
	SessionWorkspace,
} from "@earendil-works/pi-roam/v1/sessions";
import { ids, ROOT_CONVERSATION, type TestServer, testServer, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { agentOf, agentRow, agentsStandIn, reportedRow } from "./agent-stand-in.ts";
import { TranscriptAnswer } from "./plugins/transcript-answer/contract.ts";
import { asAgents } from "./sessions-server.ts";

const ANSWER = fileURLToPath(new URL("./plugins/transcript-answer/", import.meta.url));

/** Who makes the session on the server: the test. */
const BY: Source = { kind: "plugin", plugin: ids.plugin("test.maker") };

/** The session on stand-ins. */
const SESSION = ids.session("deploy-fix");

/** A session's agent thing, held. */
type Held = Reference<(typeof AgentKind)["contract"]>;

/** A conversation and its row's time (its newest entry's). */
type Timed = readonly [ConversationKey, number];

/**
 * Where a step leaves A: the conversations listed and archived with their times (in any order), the subagents' names,
 * the main conversation.
 */
type Step = {
	readonly conversations: readonly Timed[];
	readonly archived: readonly Timed[];
	readonly names: ReadonlyMap<ConversationKey, string>;
	readonly main: ConversationKey;
};

/** Whether `rows` are `timed`'s conversations at their times. */
const at = (rows: readonly ConversationInfo[], timed: readonly Timed[]) =>
	rows.length === timed.length &&
	timed.every(([conversation, time]) =>
		rows.some((row) => row.conversation === conversation && row.lastActivityAt === time),
	);

/**
 * What `agent` (session `session`'s A, its choices held in `choiceCtx`) serves once it is where `step` leaves it: every
 * list in its order, a row working at `where` (the session's) saying none; main; each conversation's choice.
 */
async function served(
	agent: Held,
	session: SessionId,
	step: Step,
	where: Location | null,
	ctx: Ctx<PiRoamPrincipal>,
	choiceCtx: Ctx<PiRoamPrincipal>,
) {
	const own = (row: ConversationInfo): ConversationInfo =>
		isDeepStrictEqual(row.location, where) ? { ...row, location: null } : row;
	const listed = async (
		list: Held["conversations"] | Held["subagents"],
		timed: readonly Timed[],
	): Promise<ConversationInfo[]> =>
		(await until(list, (value) => value !== undefined && at(value.rows, timed), ctx)).rows.map(own);
	const subagents = step.conversations.filter(([conversation]) => step.names.has(conversation));
	const archived = (conversation: ConversationKey) => step.archived.some(([each]) => each === conversation);
	const choices = await Promise.all(
		[...step.conversations, ...step.archived].map(async ([conversation]) => {
			const choice = await choiceCtx.get(ConversationChoice, { session, conversation });
			try {
				return {
					conversation,
					model: await until(choice.model, () => true, choiceCtx),
					name: await until(choice.name, (name) => name === (step.names.get(conversation) ?? null), choiceCtx),
					archived: await until(choice.archived, (is) => is === archived(conversation), choiceCtx),
				};
			} finally {
				choice.release();
			}
		}),
	);
	return {
		conversations: await listed(agent.conversations, step.conversations),
		subagents: await listed(agent.subagents, subagents),
		archived: await listed(agent.archivedSubagents, step.archived),
		settings: (
			await until(
				agent.settings,
				(list) =>
					list !== undefined &&
					list.rows.length === step.names.size &&
					list.rows.every(({ conversation, name }) => step.names.get(conversation) === name),
				ctx,
			)
		).rows,
		main: await until(agent.main, (main) => main === step.main, ctx),
		choices,
	};
}

describe("a session's agent thing on stand-ins, against a real server's", () => {
	let t: TestServer;
	let session: SessionId;
	let page: PageStandIns;
	const agents = agentsStandIn([SESSION]);
	const lists = agents.lists(SESSION);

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
		page = await pageStandIns(
			{
				tree: {
					workspace: ids.workspace("pi"),
					kind: ids.kind("pi.things.pi"),
					name: "Root",
					children: [
						{ workspace: SESSION, kind: SessionWorkspace.name, name: "Deploy fix", things: [agentRow(SESSION)] },
					],
				},
				serve: agents.standIns,
			},
			context,
		);
	});

	after(async () => {
		try {
			await page?.close(context);
		} finally {
			await t?.close(context);
		}
	});

	it("two subagents registered, working, reporting, archived and one restored, then main moved: served alike", async () => {
		await t.host.root(async (ctx) => {
			const writer = await ctx.get(TranscriptAnswer, { session });
			await asAgents(
				t.host,
				session,
				(real, agentCtx) =>
					page.host.root(async (pageCtx) => {
						const standing = await pageCtx.get(AgentKind.contract, {
							workspace: SESSION,
							thing: agentOf(SESSION),
						});
						try {
							const where = await until(real.location, () => true, agentCtx);
							/** Both A's served alike once at `step`. */
							const alike = async (step: Step, what: string) =>
								assert.deepEqual(
									await served(real, session, step, where, agentCtx, ctx),
									await served(standing, SESSION, step, null, pageCtx, pageCtx),
									what,
								);
							await alike(
								{
									conversations: [[ROOT_CONVERSATION, 0]],
									archived: [],
									names: new Map(),
									main: ROOT_CONVERSATION,
								},
								"main alone, not reported yet",
							);
							const reviewer = await writer.branch({}, ctx);
							const next = await writer.branch({}, ctx);
							const names = new Map([
								[reviewer, "reviewer"],
								[next, "next"],
							]);
							for (const [conversation, name] of names) {
								await real.addAgent!({ conversation, name }, agentCtx);
								lists.register(conversation, name);
							}
							await alike(
								{
									conversations: [
										[ROOT_CONVERSATION, 0],
										[reviewer, 0],
										[next, 0],
									],
									archived: [],
									names,
									main: ROOT_CONVERSATION,
								},
								"registered, not reported yet",
							);
							// The smaller key the newer: a subagents' order by key alone would leave it last.
							const [fresh, other] = reviewer < next ? [reviewer, next] : [next, reviewer];
							await writer.answer({ text: "Ready", conversation: fresh, at: 999 }, ctx);
							lists.report([reportedRow(fresh, names.get(fresh)!, 999)]);
							await alike(
								{
									conversations: [
										[ROOT_CONVERSATION, 0],
										[fresh, 999],
										[other, 0],
									],
									archived: [],
									names,
									main: ROOT_CONVERSATION,
								},
								"activity orders the subagents before their keys",
							);
							// Instructed, answered in the same millisecond, each reporting to main after.
							const instructed = 1_000;
							const answered = 1_001;
							let reported = answered;
							for (const [conversation, name] of names) {
								const main: InputAuthor = {
									kind: "conversation",
									conversation: ROOT_CONVERSATION,
									name: "main",
									main: true,
								};
								await writer.input(
									{ text: "Review the diff in auth.ts", author: main, conversation, at: instructed },
									ctx,
								);
								await writer.answer({ text: "Found 3 issues in auth.ts.", conversation, at: answered }, ctx);
								const report: InputAuthor = { kind: "subagent", conversation, name, outcome: "answered" };
								await writer.input({ text: "Found 3 issues in auth.ts.", author: report, at: ++reported }, ctx);
							}
							lists.report([
								reportedRow(ROOT_CONVERSATION, "main", reported),
								reportedRow(reviewer, "reviewer", answered),
								reportedRow(next, "next", answered),
							]);
							await alike(
								{
									conversations: [
										[ROOT_CONVERSATION, reported],
										[reviewer, answered],
										[next, answered],
									],
									archived: [],
									names,
									main: ROOT_CONVERSATION,
								},
								"reporting: main the newest, the subagents tied",
							);
							for (const conversation of [next, reviewer]) {
								await real.archiveAgent!({ conversation, archived: true }, agentCtx);
								lists.archive(conversation);
							}
							await alike(
								{
									conversations: [[ROOT_CONVERSATION, reported]],
									archived: [
										[reviewer, answered],
										[next, answered],
									],
									names,
									main: ROOT_CONVERSATION,
								},
								"both archived",
							);
							await real.archiveAgent!({ conversation: reviewer, archived: false }, agentCtx);
							lists.archive(reviewer, false);
							await alike(
								{
									conversations: [
										[ROOT_CONVERSATION, reported],
										[reviewer, answered],
									],
									archived: [[next, answered]],
									names,
									main: ROOT_CONVERSATION,
								},
								"one restored",
							);
							const moved = await writer.branch({}, ctx);
							await real.setMain!({ conversation: moved }, agentCtx);
							lists.setMain(moved);
							await alike(
								{
									conversations: [
										[moved, 0],
										[reviewer, answered],
									],
									archived: [[next, answered]],
									names,
									main: moved,
								},
								"main moved",
							);
						} finally {
							standing.release();
						}
					}, context),
				ctx,
			);
		}, context);
	});
});
