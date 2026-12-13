// Where a session runs (`session-location.tsx`) on page stand-ins, counting renders: another conversation's activity
// (a subagent starting, its last activity moving) changes A's `conversations`, which the line reads for its own
// conversation's running location only; the line keeps its answer, so the picker it draws renders not.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { allow, constant, BACKGROUND_CONTEXT as context, memberNames, ordered, sessionOf } from "@earendil-works/p4/v1";
import { Machines } from "@earendil-works/p4/v1/environments";
import { Files } from "@earendil-works/p4/v1/files";
import { AgentKind, ConversationInfo, ConversationSetting, SessionWorkspace } from "@earendil-works/p4/v1/sessions";
import { ids } from "@earendil-works/p4/v1/testing";
import {
	type PageStandIns,
	pageStandIns,
	type StandIn,
	standIn,
	standInRows,
} from "@earendil-works/p4/v1/testing/page";
import { componentOf, PickerShell, type PickerShellProps } from "@earendil-works/p4/v1/web";
import { waitFor } from "@testing-library/dom";
import { LocationPicker } from "../contract.web.ts";
import { LocationPickerView } from "../location-picker.tsx";
import { useSessionAgent } from "../session-agent.ts";
import { SessionLocationView } from "../session-location.tsx";

const pi = ids.workspace("pi");
const session = ids.workspace("session");
const agent = ids.thing("agent", AgentKind);
const machine = "slayer" as never;
const where = { machine, folder: "/home/a/pi" } as never;

/** A's conversations and choices, by key. */
const Conversations = ordered(ConversationInfo, { key: ["conversation"] });
const Settings = ordered(ConversationSetting, { key: ["conversation"] });

/** The main conversation (`1`) and 10 subagents, idle. */
const ROWS: readonly ConversationInfo[] = Array.from({ length: 11 }, (_, at) => ({
	conversation: ids.conversation(String(at + 1)),
	name: `agent-${at}`,
	model: null,
	location: null,
	run: { kind: "idle" },
	lastActivityAt: ids.epochMs(at + 1),
}));

const main = ROWS[0]!.conversation;
const fifth = ROWS[5]!.conversation;

/** The machine the session works on, and its home. */
const MACHINE: StandIn = {
	serve: (host) => {
		host.serve(
			Machines,
			() => ({
				machines: constant([{ machine, name: "slayer", usable: true, agentsWork: true, status: "online" }]),
			}),
			{ admit: () => constant(allow({})) },
		);
		const refused = async () => {
			throw new Error("not asked here");
		};
		host.serve(
			Files,
			// Only `home` is asked; the stand-in's other methods refuse.
			() =>
				({
					...Object.fromEntries(memberNames(Files).methods.map((name) => [name, refused])),
					home: async () => "/home/a",
				}) as never,
			{ admit: () => constant(allow({})) },
		);
	},
};

/** The picker frame's stand-in: its trigger alone (the frame is the things plugin's). */
function Shell({ trigger }: PickerShellProps) {
	return trigger;
}

/** What reads A's conversations on the page: the fifth subagent's last activity. */
const CONVERSATIONS = ["conversations"] as const;

/** A reader of A's `conversations` beside the line, showing the fifth subagent's last activity. */
function Activity() {
	const hold = useSessionAgent(sessionOf(session), CONVERSATIONS);
	const row =
		hold.kind === "ready" ? hold.held.data.conversations.rows.find((each) => each.conversation === fifth) : undefined;
	return <output data-activity="">{row?.lastActivityAt ?? ""}</output>;
}

describe("where a session runs", () => {
	let page: PageStandIns;
	const conversations = standInRows("conversations", Conversations, ROWS);
	const settings = standInRows(
		"settings",
		Settings,
		ROWS.slice(1).map((row) => ({ conversation: row.conversation, name: row.name })),
	);

	beforeEach(async () => {
		conversations.set(ROWS);
		page = await pageStandIns(
			{
				components: [componentOf(LocationPicker, LocationPickerView), componentOf(PickerShell, Shell)],
				tree: {
					workspace: pi,
					kind: ids.kind("pi.things.pi"),
					name: "Root",
					children: [
						{
							workspace: session,
							kind: SessionWorkspace.name,
							name: "Session",
							things: [
								{ thing: agent, kind: AgentKind.name, name: "Agents", ticks: ["read", "archive", "configure"] },
							],
						},
					],
				},
				serve: [
					conversations,
					settings,
					MACHINE,
					standIn(AgentKind, ({ self, answer }) => ({
						conversations: conversations.list(self, "conversations").value,
						archivedConversations: conversations.list(self, "archivedConversations").value,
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

	it("renders not its picker at another conversation's activity", async () => {
		page.render(
			<>
				<SessionLocationView session={sessionOf(session)} />
				<Activity />
			</>,
		);
		await waitFor(() => assert.ok(document.querySelector("[data-sessions-location]") !== null));
		await waitFor(() =>
			assert.equal(document.querySelector("[data-sessions-location]")?.textContent, "slayer · ~/pi"),
		);
		page.rendered("Movable");
		page.rendered("LocationPickerView");
		const started = ROWS.map((row) =>
			row.conversation === fifth
				? { ...row, run: { kind: "busy" as const }, lastActivityAt: ids.epochMs(100) }
				: row,
		);
		conversations.set(started);
		await waitFor(() => assert.equal(document.querySelector("[data-activity]")?.textContent, "100"));
		conversations.set(
			started.map((row) => (row.conversation === fifth ? { ...row, lastActivityAt: ids.epochMs(101) } : row)),
		);
		await waitFor(() => assert.equal(document.querySelector("[data-activity]")?.textContent, "101"));
		assert.deepEqual(page.rendered("Movable"), [], "the picker's frame renders not");
		assert.deepEqual(page.rendered("LocationPickerView"), [], "nor the picker");
		assert.deepEqual(page.errors, []);
	});
});
