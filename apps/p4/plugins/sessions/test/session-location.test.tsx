// Where a session runs (`session-location.tsx`) on page stand-ins, counting renders: another conversation's activity
// (a subagent starting, its last activity moving) changes A's `conversations`, which the line reads for its own
// conversation's running location only; the line keeps its answer, so the picker it draws renders not. It follows a move
// made elsewhere live, and reads a folder outside the home as its full path; on a phone a pick in the picker's sheet
// moves the session's default and its main conversation, the sheet one entry its pick goes back over; on a desktop a
// reader without Configure opens it whole in a popover, Escape closing it with no move (the browser's
// `session-location.test.ts`, ERNDL-1768: it keeps the desktop's pick on the real store and the phone's read-only sheet).

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { allow, constant, BACKGROUND_CONTEXT as context, memberNames, ordered, sessionOf } from "@earendil-works/p4/v1";
import { MachineRow, Machines } from "@earendil-works/p4/v1/environments";
import { Files } from "@earendil-works/p4/v1/files";
import { AgentKind, ConversationInfo, ConversationSetting, SessionWorkspace } from "@earendil-works/p4/v1/sessions";
import { DESKTOP, ids, PHONE, type Viewport } from "@earendil-works/p4/v1/testing";
import {
	type PageStandIns,
	pageStandIns,
	type StandIn,
	standIn,
	standInRows,
	standInValue,
} from "@earendil-works/p4/v1/testing/page";
import { componentOf, ErrorLine, PickerShell, type PickerShellProps } from "@earendil-works/p4/v1/web";
import { waitFor } from "@testing-library/dom";
import { useState } from "react";
import { LocationPicker, type LocationPickerProps } from "../contract.web.ts";
import { LocationPickerView } from "../location-picker.tsx";
import { RecentFolders } from "../own.ts";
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
const MACHINES = standInRows("machines", ordered(MachineRow, { key: ["machine"], order: ["sortName", "machine"] }), [
	{ machine, name: "slayer", sortName: "slayer", usable: true, agentsWork: true, status: "ready" },
]);
const MACHINE: StandIn = {
	serve: (host) => {
		MACHINES.serve(host);
		host.serve(
			Machines,
			(_params, _principal, _admitted, self) => ({ machines: MACHINES.list(self, "machines").value }),
			{ admit: () => constant(allow({})) },
		);
		const refused = async () => {
			throw new Error("not asked here");
		};
		// The person's recent folders there: none.
		host.serve(RecentFolders, () => ({ folders: constant([]) }), { admit: () => constant(allow({})) });
		host.serve(
			Files,
			// Only `home` is read; the stand-in's methods refuse.
			() =>
				({
					...Object.fromEntries(memberNames(Files).methods.map((name) => [name, refused])),
					home: constant({ kind: "found", home: "/home/a" }),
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

const conversations = standInRows("conversations", Conversations, ROWS);

/** Where A says the session works: a source a case moves, as a move made elsewhere does. */
const location = standInValue<typeof where>(where);
const settings = standInRows(
	"settings",
	Settings,
	ROWS.slice(1).map((row) => ({ conversation: row.conversation, name: row.name })),
);

/**
 * How a case's page differs: the things plugin's real page (its picker frame), the viewport, the reader's ticks on A,
 * and whether a move is answered, moving the location as the server does (else refused).
 */
type Opening = {
	readonly things?: boolean;
	readonly viewport?: Viewport;
	readonly ticks?: readonly string[];
	readonly moves?: boolean;
};

/** The page, with `components` (the picker's, or a stand-in of it), A served from the rows above. */
function opened(
	components: Parameters<typeof pageStandIns>[0]["components"],
	{ things = false, viewport = DESKTOP, ticks = ["read", "archive", "configure"], moves = false }: Opening = {},
): Promise<PageStandIns> {
	return pageStandIns(
		{
			components: [...(components ?? []), ...(things ? [] : [componentOf(ErrorLine, Refusal)])],
			builtIns: things ? ["things"] : [],
			viewport,
			answers: (call) => {
				if (!moves || call.method !== "moveLocation") return undefined;
				location.set((call.args as { location: typeof where }).location);
				return null;
			},
			tree: {
				workspace: pi,
				kind: ids.kind("pi.things.pi"),
				name: "Root",
				children: [
					{
						workspace: session,
						kind: SessionWorkspace.name,
						name: "Session",
						things: [{ thing: agent, kind: AgentKind.name, name: "Agents", ticks }],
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
					location: location.watch(self),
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
}

describe("where a session runs", () => {
	let page: PageStandIns;

	beforeEach(async () => {
		conversations.set(ROWS);
		location.set(where);
		page = await opened([componentOf(LocationPicker, LocationPickerView), componentOf(PickerShell, Shell)]);
	});

	/** Waits until the picker's line reads `text`. */
	const reads = (text: string) =>
		waitFor(() => assert.equal(document.querySelector("[data-sessions-location]")?.textContent, text));

	// The browser's `session-location.test.ts` moved it on the real store (ERNDL-1768).
	it("follows a move made elsewhere, live", async () => {
		page.render(<SessionLocationView session={sessionOf(session)} />);
		await reads("slayer · ~/pi");
		location.set({ machine, folder: "/home/a/elsewhere" } as never);
		await reads("slayer · ~/elsewhere");
		assert.deepEqual(page.errors, []);
	});

	it("reads a folder outside the home as its full path", async () => {
		location.set({ machine, folder: "/srv/pi" } as never);
		page.render(<SessionLocationView session={sessionOf(session)} />);
		await reads("slayer · /srv/pi");
		assert.deepEqual(page.errors, []);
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

/** The refusal line's stand-in (the line is the things plugin's): its words. */
function Refusal({ text }: { readonly text?: string }) {
	return text === undefined ? null : <p data-error-line="">{text}</p>;
}

/** The folder picker's stand-in: one button picking `/elsewhere`, its value's folder as its text. */
function PickElsewhere({ value, onChange }: LocationPickerProps) {
	return (
		<button data-pick="" onClick={() => onChange?.({ machine, folder: "/elsewhere" } as never)} type="button">
			{value?.folder}
		</button>
	);
}

/** Two subagents' lines, one at a time: a button switches from the fifth to the sixth. */
function Switching() {
	const [shown, setShown] = useState(fifth);
	return (
		<>
			<button data-switch="" onClick={() => setShown(sixth)} type="button" />
			<SessionLocationView conversation={shown} session={sessionOf(session)} />
		</>
	);
}

const sixth = ROWS[6]!.conversation;

describe("where a session's subagent runs", () => {
	let page: PageStandIns;

	beforeEach(async () => {
		conversations.set(ROWS);
		page = await opened([componentOf(LocationPicker, PickElsewhere)]);
	});

	afterEach(() => page.close(context));

	// Page audit round 2 (sessions-subagents-1 P2): the refusal belonged to the agent thing, so it showed under the next
	// conversation shown.
	it("shows a refused move under the conversation it moved only", async () => {
		page.render(<Switching />);
		await page.user.click(await page.screen.findByText("/home/a/pi"));
		await waitFor(() => assert.ok(document.querySelector("[data-error-line]")?.textContent?.includes("no answer")));
		await page.user.click(document.querySelector<HTMLElement>("[data-switch]")!);
		await waitFor(() => assert.ok(document.querySelector("[data-pick]") !== null));
		assert.ok(document.querySelector("[data-error-line]") === null, "no refusal under the sixth");
		assert.deepEqual(page.errors, []);
	});

	// P2: a busy run with no folder was read as idle, so the chosen folder showed as where it works now.
	it("says from the next run while a run under way works nowhere", async () => {
		conversations.set(
			ROWS.map((row) =>
				row.conversation === fifth ? { ...row, run: { kind: "busy" as const }, location: null } : row,
			),
		);
		page.render(<SessionLocationView conversation={fifth} session={sessionOf(session)} />);
		await page.screen.findByText("/home/a/pi");
		await waitFor(() => assert.ok(document.querySelector("[data-sessions-where-later]") !== null));
		assert.deepEqual(page.errors, []);
	});
});

/** What the page asked A to move, in order: each call's arguments. */
function movesAsked(page: PageStandIns): readonly unknown[] {
	return page.log.calls.filter((call) => call.method === "moveLocation").map((call) => call.args);
}

describe("where a session runs, in the picker's frame", () => {
	let page: PageStandIns | undefined;

	beforeEach(() => {
		conversations.set(ROWS);
		location.set(where);
	});

	afterEach(() => page?.close(context));

	// The browser's `session-location.test.ts` keeps this pick on a desktop, on the real store (ERNDL-1768).
	it("moves the session and its main conversation at a pick in the phone's sheet, one entry gone back over", async () => {
		page = await opened([componentOf(LocationPicker, LocationPickerView)], {
			things: true,
			viewport: PHONE,
			moves: true,
		});
		page.render(<SessionLocationView session={sessionOf(session)} />);
		const line = await waitFor(() => {
			const found = document.querySelector<HTMLElement>("[data-sessions-location]");
			assert.equal(found?.textContent, "slayer · ~/pi", "the line in the picker's words");
			return found!;
		});
		const before = page.log.moves.length;
		const at = page.history.url;
		await page.user.click(line);
		const home = await waitFor(() => {
			const found = document.querySelector<HTMLElement>("[data-sessions-location-home]:not([disabled])");
			assert.ok(found !== null, "the sheet's Home, the home known");
			return found;
		});
		assert.deepEqual(page.log.moves.slice(before), [{ kind: "push", to: at }], "the sheet opened as one entry");
		await page.user.click(home);
		const moved = { machine, folder: "/home/a" };
		await waitFor(() =>
			assert.deepEqual(
				movesAsked(page!),
				[{ location: moved }, { conversation: main, location: moved }],
				"the session's default, then its main conversation",
			),
		);
		await waitFor(() =>
			assert.equal(document.querySelector("[data-sessions-location]")?.textContent, "slayer · ~", "the new place"),
		);
		assert.deepEqual(page.log.moves.slice(before + 1), [{ kind: "traverse", to: at }], "the pick went back over it");
		await waitFor(() =>
			assert.ok(document.querySelector("[data-sessions-location-popup]") === null, "the sheet closed"),
		);
		assert.deepEqual(page.errors, []);
	});

	// The browser's `session-location.test.ts` keeps the phone's read-only sheet and its Back (ERNDL-1768).
	it("opens it whole, read only, in a popover without Configure, Escape closing it with no move (desktop)", async () => {
		page = await opened([componentOf(LocationPicker, LocationPickerView)], { things: true, ticks: ["read"] });
		page.render(<SessionLocationView session={sessionOf(session)} />);
		const line = await waitFor(() => {
			const found = document.querySelector<HTMLElement>("[data-sessions-where]");
			assert.equal(found?.textContent, "slayer · ~/pi", "the read-only line");
			return found!;
		});
		assert.ok(document.querySelector("[data-sessions-location]") === null, "no picker");
		const before = page.log.moves.length;
		await page.user.click(line);
		const whole = "[data-sessions-where-popup]";
		await waitFor(() =>
			assert.equal(document.querySelector(`${whole} [data-sessions-where-folder]`)?.textContent, "/home/a/pi"),
		);
		assert.match(document.querySelector(whole)?.textContent ?? "", /Machineslayer.*Folder~\/pi/, "the rows");
		await page.user.keyboard("{Escape}");
		await waitFor(() => assert.ok(document.querySelector(whole) === null, "the popover closed"));
		assert.deepEqual(page.log.moves.slice(before), [], "a popover moves no history");
		assert.deepEqual(movesAsked(page), [], "nothing moved");
		assert.deepEqual(page.errors, []);
	});
});
