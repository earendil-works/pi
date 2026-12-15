// Where Files starts in a conversation's view, on page stand-ins (`start.tsx`): the main conversation's view starts at
// the session's location and never renders again for another conversation's activity; it starts where its run works
// while one is under way (page audit round 2, P2: a main moved to another machine kept running on the first, and its
// paths were read on the second); a subagent's view starts where the subagent runs.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { constant, BACKGROUND_CONTEXT as context, ordered, sessionOf } from "@earendil-works/p4/v1";
import type { ConversationKey } from "@earendil-works/p4/v1/harness";
import { AgentKind, ConversationInfo, ConversationSetting, SessionWorkspace } from "@earendil-works/p4/v1/sessions";
import { ids } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, pageStandIns, standIn, standInRows } from "@earendil-works/p4/v1/testing/page";
import { useSessionAgent } from "@earendil-works/p4/v1/web/sessions";
import { waitFor } from "@testing-library/dom";
import { ConversationStart, type FilesStart } from "../start.tsx";

const pi = ids.workspace("pi");
const session = ids.workspace("session");
const agent = ids.thing("agent", AgentKind);
const where = { machine: "slayer", folder: "/home/a/pi" } as never;
const elsewhere = { machine: "slayer", folder: "/home/a/sub" } as never;

const Conversations = ordered(ConversationInfo, { key: ["conversation"] });
const Settings = ordered(ConversationSetting, { key: ["conversation"] });

/** The main conversation (`1`) and one subagent (`2`), idle. */
const ROWS: readonly ConversationInfo[] = [1, 2].map((at) => ({
	conversation: ids.conversation(String(at)),
	name: `agent-${at}`,
	model: null,
	location: null,
	run: { kind: "idle" },
	lastActivityAt: ids.epochMs(at),
}));

const main = ROWS[0]!.conversation;
const subagent = ROWS[1]!.conversation;

/** A view's start as it draws it. */
function Shown({ start }: { readonly start: FilesStart }) {
	return <output data-start="">{start.kind === "at" ? start.folder : start.kind}</output>;
}

/** The start of `conversation`'s view. */
function View({ conversation }: { readonly conversation: ConversationKey }) {
	return (
		<ConversationStart conversation={conversation} session={sessionOf(session)}>
			{(start) => <Shown start={start} />}
		</ConversationStart>
	);
}

/** What reads the session's conversations beside the view: the subagent's last activity. */
const CONVERSATIONS = ["conversations"] as const;

function Activity() {
	const hold = useSessionAgent(sessionOf(session), CONVERSATIONS);
	const row =
		hold.kind === "ready"
			? hold.held.data.conversations.rows.find((each) => each.conversation === subagent)
			: undefined;
	return <p data-activity="">{row?.lastActivityAt ?? ""}</p>;
}

describe("where Files starts in a conversation's view", () => {
	let page: PageStandIns;
	const conversations = standInRows("conversations", Conversations, ROWS);
	const settings = standInRows("settings", Settings, [{ conversation: subagent, name: "agent-2" }]);

	beforeEach(async () => {
		conversations.set(ROWS);
		page = await pageStandIns(
			{
				tree: {
					workspace: pi,
					kind: ids.kind("pi.things.pi"),
					name: "Root",
					children: [
						{
							workspace: session,
							kind: SessionWorkspace.name,
							name: "Session",
							things: [{ thing: agent, kind: AgentKind.name, name: "Agents", ticks: ["read"] }],
						},
					],
				},
				serve: [
					conversations,
					settings,
					standIn(AgentKind, ({ self, answer }) => ({
						conversations: conversations.list(self, "conversations").value,
						subagents: constant({ rows: [], moreAfter: false }),
						archivedSubagents: constant({ rows: [], moreAfter: false }),
						settings: settings.list(self, "settings").value,
						model: constant(null),
						location: constant(where),
						main: constant(main),
						setModel: (args, ctx) => answer("setModel", args, ctx),
						moveLocation: (args, ctx) => answer("moveLocation", args, ctx),
						setCompaction: (args, ctx) => answer("setCompaction", args, ctx),
						setMain: (args, ctx) => answer("setMain", args, ctx),
						addAgent: (args, ctx) => answer("addAgent", args, ctx),
						setTools: (args, ctx) => answer("setTools", args, ctx),
						archiveAgent: (args, ctx) => answer("archiveAgent", args, ctx),
					})),
				],
			},
			context,
		);
	});

	afterEach(() => page.close(context));

	/** The subagent's rows after `at`: running at `location`, its last activity at `at`. */
	const running = (at: number) =>
		ROWS.map((row) =>
			row.conversation === subagent
				? { ...row, run: { kind: "busy" as const }, location: elsewhere, lastActivityAt: ids.epochMs(at) }
				: row,
		);

	// Page audit: every view's start read the session's conversations, so each conversation's activity rendered the
	// main view's Files pane, attach and mentions again.
	it("starts the main conversation's view at the session's location, never rendering it for another's activity", async () => {
		page.render(
			<>
				<View conversation={main} />
				<Activity />
			</>,
		);
		await waitFor(() => assert.equal(document.querySelector("[data-start]")?.textContent, "/home/a/pi"));
		page.rendered("Shown");
		conversations.set(running(100));
		await waitFor(() => assert.equal(document.querySelector("[data-activity]")?.textContent, "100"));
		conversations.set(running(101));
		await waitFor(() => assert.equal(document.querySelector("[data-activity]")?.textContent, "101"));
		assert.deepEqual(page.rendered("Shown"), []);
		assert.deepEqual(page.errors, []);
	});

	it("starts the main conversation's view where its run works while one is under way", async () => {
		page.render(<View conversation={main} />);
		await waitFor(() => assert.equal(document.querySelector("[data-start]")?.textContent, "/home/a/pi"));
		conversations.set(
			ROWS.map((row) =>
				row.conversation === main ? { ...row, run: { kind: "busy" as const }, location: elsewhere } : row,
			),
		);
		await waitFor(() => assert.equal(document.querySelector("[data-start]")?.textContent, "/home/a/sub"));
		conversations.set(ROWS);
		await waitFor(() => assert.equal(document.querySelector("[data-start]")?.textContent, "/home/a/pi"));
		assert.deepEqual(page.errors, []);
	});

	it("starts a subagent's view where it runs", async () => {
		page.render(<View conversation={subagent} />);
		await waitFor(() => assert.equal(document.querySelector("[data-start]")?.textContent, "/home/a/pi"));
		conversations.set(running(100));
		await waitFor(() => assert.equal(document.querySelector("[data-start]")?.textContent, "/home/a/sub"));
		assert.deepEqual(page.errors, []);
	});
});
