// The subagents' page tests' world on page stand-ins (the browser's `page-world.ts` over `test/coding-world.ts`): the
// coding app's world (`test/coding-stand-ins.tsx`) with Deploy fix's conversations written through
// Durable (`test/conversation-stand-in.ts`) and its agent thing's lists set live (`test/agent-stand-in.ts`), the
// transcript's, the composer's and the subagents plugin's real page facets; the case's host one of the two the browser
// cases run in, by address: the session's own view or the coding app's frame. `subagent` makes a subagent as the
// browser's does: its conversation, the main agent's instructions, its answer and its report to main written, its rows
// on A as the sessions plugin writes them; `archive` moves one to A's archived list.

import { BACKGROUND_CONTEXT, type Context, sessionOf } from "@earendil-works/p4/v1";
import type { ConversationKey, InputAuthor } from "@earendil-works/p4/v1/harness";
import { ROOT_CONVERSATION, type Viewport } from "@earendil-works/p4/v1/testing";
import type { PageStandIns, StandInAnswers } from "@earendil-works/p4/v1/testing/page";
import { type AgentLists, agentsStandIn, nameSetting, reportedRow } from "../../../test/agent-stand-in.ts";
import { codingStandIns, DEPLOY_FIX, LOOSE, P3, PI, sessionModels } from "../../../test/coding-stand-ins.tsx";
import { type ConversationStandIn, conversationStandIn } from "../../../test/conversation-stand-in.ts";
import { pathTo } from "../../../test/page-tools.ts";

/**
 * A host a case runs in: the session's own view, or the coding app's frame; `header` where its header (the subagent's
 * breadcrumb) is: in the view, or in the window's title bar.
 */
export type Host = {
	readonly name: string;
	readonly root: string;
	readonly header: string;
	/** The address of Deploy fix in this host, with `piece` (`/-/~c/<conversation>`: a subagent's). */
	readonly address: (piece: string) => string;
};

/** The hosts the browser cases run in (`page-world.ts`'s `HOSTS`). */
export const HOSTS: readonly Host[] = [
	{
		name: "the session's own view",
		root: "[data-transcript-session]",
		header: "[data-transcript-session]",
		address: (piece) => pathTo([PI, P3, DEPLOY_FIX], `${piece}?view=pi.transcript.session`),
	},
	{
		name: "the coding app's frame",
		root: "[data-coding-session]",
		header: "[data-title-bar]",
		address: (piece) => pathTo([PI, P3, DEPLOY_FIX], `${piece}?app=pi.coding.app`),
	},
];

/** The page's calls answered: every mention readable, a message taken, a setting set. */
const ANSWERS: StandInAnswers = ({ method, args }) =>
	method === "check" ? (args as { mentions: unknown[] }).mentions.map(() => "readable") : null;

/** A world of the subagents' cases. */
export type SubagentsWorld = {
	readonly page: PageStandIns;
	/** Deploy fix's conversations. */
	readonly conversations: ConversationStandIn;
	/** Deploy fix's agent thing's lists. */
	readonly agent: AgentLists;
	/**
	 * Makes subagent `name` of Deploy fix (see the file's head); answers its conversation. Its answer is the newest
	 * activity but main's: the report to main comes after it.
	 */
	subagent(name: string): Promise<ConversationKey>;
	/** Archives subagent `conversation` on A: its row from the conversations into the archived ones. */
	archive(conversation: ConversationKey): void;
	/** Closes the page, then the conversations. */
	close(context: Context): Promise<void>;
};

/** The page at `address` (a host's), at `viewport`, drawn; the subagents' world around it. */
export async function subagentsStandIns(
	options: {
		readonly address: string;
		readonly viewport?: Viewport;
		/** More built-in plugins' real page facets (`["files"]`: the Files side entry). */
		readonly builtIns?: readonly string[];
	},
	context: Context,
): Promise<SubagentsWorld> {
	const conversations = await conversationStandIn(sessionOf(DEPLOY_FIX), context);
	try {
		const agents = agentsStandIn([DEPLOY_FIX, LOOSE]);
		const agent = agents.lists(DEPLOY_FIX);
		const page = await codingStandIns(
			{
				address: options.address,
				...(options.viewport === undefined ? {} : { viewport: options.viewport }),
				agents,
				conversations: [conversations],
				builtIns: ["subagents", ...(options.builtIns ?? [])],
				serve: [sessionModels()],
				answers: ANSWERS,
			},
			context,
		);
		/** The time each write is stamped with: later for each, so A's order is the order they came in. */
		let clock = Date.now();
		const tick = () => ++clock;
		/** Sets subagent rows on A's conversations, main's kept. */
		const report = (rows: ReturnType<typeof reportedRow>[]) =>
			agent.conversations.set([
				...agent.conversations.rows.filter(
					({ conversation }) => !rows.some((row) => row.conversation === conversation),
				),
				...rows,
			]);
		return {
			page,
			conversations,
			agent,
			subagent: async (name) => {
				const { writes } = conversations;
				const conversation = await writes.branch({}, BACKGROUND_CONTEXT);
				agent.settings.set([...agent.settings.rows, nameSetting(conversation, name)]);
				const main: InputAuthor = {
					kind: "conversation",
					conversation: ROOT_CONVERSATION,
					name: "main",
					main: true,
				};
				await writes.input({ text: "Review the diff in auth.ts", author: main, conversation }, BACKGROUND_CONTEXT);
				const answered = tick();
				await writes.answer({ text: "Found 3 issues in auth.ts.", conversation, at: answered }, BACKGROUND_CONTEXT);
				const author: InputAuthor = { kind: "subagent", conversation, name, outcome: "answered" };
				await writes.input(
					{ text: "Found 3 issues in auth.ts.\nThe token refresh races.", author },
					BACKGROUND_CONTEXT,
				);
				report([reportedRow(ROOT_CONVERSATION, "main", tick()), reportedRow(conversation, name, answered)]);
				return conversation;
			},
			archive: (conversation) => {
				const row = agent.conversations.rows.find((each) => each.conversation === conversation)!;
				agent.conversations.set(agent.conversations.rows.filter((each) => each !== row));
				agent.archived.set([...agent.archived.rows, row]);
			},
			close: async (ctx) => {
				try {
					await page.close(ctx);
				} finally {
					await conversations.close(ctx);
				}
			},
		};
	} catch (error) {
		await conversations.close(context);
		throw error;
	}
}
