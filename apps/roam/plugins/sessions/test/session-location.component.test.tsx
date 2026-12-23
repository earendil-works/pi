// Where a session runs (`session-location.tsx`) in a page, with the commands plugin's real page facet,
// counting renders: another conversation's activity (a subagent starting, its last activity moving) changes A's
// `conversations`, which the line doesn't read, so the picker it draws renders not. It follows a move made elsewhere
// live, and reads a folder outside the home as its full path; on a phone a pick on the picker's page in the command
// menu moves the session's default and its main conversation, the menu one entry its pick goes back over; on a desktop
// a reader without Configure opens it whole in a popover, Escape closing it with no move (the browser's
// `session-location.test.ts`, ERNDL-1768: it keeps the desktop's pick on the real store and the phone's read-only
// sheet). As the composer's icon it says where in its tooltip, and its press opens the same page or read-only popover.
// The page shows a refused read in words. When Use goes, it offers no folder.

// roam-test: plugins test/plugins/coding-box test/plugins/transcript-answer

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	defineFacet,
	type SessionId,
	sessionOf,
	Translations,
} from "@earendil-works/pi-roam/v1";
import { Machine, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { Files } from "@earendil-works/pi-roam/v1/files";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { AgentKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { DESKTOP, ids, ROOT_CONVERSATION as main, PHONE, type Viewport } from "@earendil-works/pi-roam/v1/testing";
import type { ComponentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { componentOf } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { useState } from "react";
import { written } from "../../../test/coding-page.tsx";
import { asAgent } from "../../../test/component-world.node.ts";
import { CodingBox } from "../../../test/plugins/coding-box/contract.ts";
import { here, present, worldPage } from "../../../test/world-page.tsx";
import { LocationPicker, type LocationPickerProps } from "../contract.web.ts";
import { LocationPickerView } from "../location-picker.tsx";
import { messages } from "../messages.ts";
import { useSessionAgent } from "../session-agent.ts";
import { SessionLocationView } from "../session-location.tsx";

const SESSIONS_TEXTS = defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
});

/** A session in Team on slayer, a machine other than This device (`test/plugins/coding-box`), so the
 * picker names it even on the line. It is the only one shown, its home /home/box. */
async function opened({
	viewport = DESKTOP,
	reader = "editor",
	picker = LocationPickerView,
	folder = "/home/box/pi",
}: {
	viewport?: Viewport;
	reader?: "editor" | "viewer";
	picker?: typeof LocationPickerView;
	folder?: string;
} = {}) {
	return worldPage(
		{
			builtIns: ["things", "commands", "preferences", "environments"],
			components: [componentOf(LocationPicker, picker)],
			facets: [{ name: "sessions-texts", facet: SESSIONS_TEXTS }],
			viewport,
		},
		async ({ pi, team, thing, place, things, role }) => {
			const local = (await things.placesIn(pi)).find((row) => row.kind === ThisDevice.name)!.thing;
			const machine = ids.thing(await thing(CodingBox, "slayer"), Machine);
			const session = sessionOf(
				await place("Session", team, SessionWorkspace, {
					location: { kind: "folder", location: { machine, folder: ids.folder(folder) } },
				}),
			);
			await things.setSwitch({ workspace: session, item: { kind: "thing", thing: local }, shown: false });
			const agent = (await things.placesIn(session)).find((row) => row.kind === AgentKind.name)!.thing;
			if (reader === "viewer") await role(session, "viewer", { thing: agent });
			return { machine, session, withdraw: () => role(session, "none", { thing: machine }) };
		},
	);
}

/** Ten conversations beside the main one, registered by their session's worker. */
async function subagents(page: ComponentPage, session: SessionId) {
	const writer = await written(page, session);
	const keys: ConversationKey[] = [];
	for (let index = 1; index <= 10; index++) {
		const conversation = await writer.branch({}, context);
		await asAgent(session, "addAgent", { conversation, name: `agent-${index}` });
		keys.push(conversation);
	}
	return { writer, fifth: keys[4]!, sixth: keys[5]! };
}

const CONVERSATIONS = ["conversations"] as const;

/** A reader of A's conversations beside the line. */
function Activity({ session, fifth }: { session: SessionId; fifth: ConversationKey }) {
	const hold = useSessionAgent(session, CONVERSATIONS);
	const row =
		hold.kind === "ready" ? hold.held.data.conversations.rows.find((each) => each.conversation === fifth) : undefined;
	return (
		<output data-activity="">
			{row?.lastActivityAt} {row?.run.kind}
		</output>
	);
}

describe("where a session runs", () => {
	/** Waits until the picker's line reads `text`. */
	const reads = (text: string) =>
		waitFor(() => assert.equal(document.querySelector("[data-sessions-location]")?.textContent, text));

	// The browser's `session-location.test.ts` moved it on the real store (ERNDL-1768).
	it("follows a move made elsewhere, live", async () => {
		const { page, session, machine } = await opened();
		page.render(<SessionLocationView session={session} />);
		await reads("slayer · ~/pi");
		await asAgent(session, "moveLocation", {
			conversation: main,
			location: { machine, folder: "/home/box/elsewhere" },
		});
		await reads("slayer · ~/elsewhere");
	});

	it("reads a folder outside the home as its full path", async () => {
		const { page, session } = await opened({ folder: "/srv/pi" });
		page.render(<SessionLocationView session={session} />);
		await reads("slayer · /srv/pi");
	});

	it("renders not its picker at another conversation's activity", async () => {
		const { page, session } = await opened();
		const { writer, fifth } = await subagents(page, session);
		await writer.answer({ conversation: fifth, text: "Ready", at: 6 }, context);
		page.render(
			<>
				<SessionLocationView session={session} />
				<Activity session={session} fifth={fifth} />
			</>,
		);
		await reads("slayer · ~/pi");
		await waitFor(() => assert.equal(document.querySelector("[data-activity]")?.textContent, "6 idle"));
		await page.loaded();
		assert.ok(page.rendered("Movable").length > 0);
		assert.ok(page.rendered("LocationPickerView").length > 0);
		await writer.run({ conversation: fifth, running: true }, context);
		for (const at of [100, 101]) {
			await writer.answer({ conversation: fifth, text: "Reporting", at }, context);
			await waitFor(() => assert.equal(document.querySelector("[data-activity]")?.textContent, `${at} busy`));
		}
		await page.loaded();
		assert.deepEqual(page.rendered("Movable"), [], "the picker's frame renders not");
		assert.deepEqual(page.rendered("LocationPickerView"), [], "nor the picker");
	});

	// `Machines` and `Files` both read the person's roles: losing Use removes the machine from the
	// picker, not just its folders. A refused `Files` while the machine stays listed is a separate case.
	it("offers no folder once Use on the machine is withdrawn", async () => {
		const { page, session, withdraw } = await opened();
		page.render(<SessionLocationView session={session} />);
		await reads("slayer · ~/pi");
		await page.user.click(await present("[data-sessions-location]"));
		await waitFor(() => assert.ok(homeRow()?.textContent?.includes("/home/box"), "the page's Home, the home known"));
		await withdraw();
		await waitFor(() =>
			assert.equal(
				document.querySelector("[data-command-menu] [data-error-line]")?.textContent,
				"No machine you may work on here is online.",
			),
		);
		assert.ok(homeRow() === null, "and offers no folder");
	});

	// Astra A, ERNDL-1769 round 3: the sheet hid the picker, and its refusal, while Files wasn't held.
	it("shows the machine's refusal on its page while the machine is still listed", async () => {
		const { page, session } = await opened();
		page.calls.refuseHolds(Files, "You may not use this machine here.");
		page.render(<SessionLocationView session={session} />);
		await page.user.click(await present("[data-sessions-location]"));
		await waitFor(() =>
			assert.equal(
				document.querySelector("[data-command-menu] [data-error-line]")?.textContent,
				"You may not use this machine here.",
				"the page shows the refusal",
			),
		);
		assert.ok(homeRow() === null, "and offers no folder");
	});
});

/** The location page's Home row in the command menu, once drawn. */
function homeRow(): HTMLElement | null {
	return document.querySelector<HTMLElement>('[data-command-menu] [data-command-row="Home"]');
}

describe("where a session's subagent runs", () => {
	// Page audit round 2 (sessions-subagents-1 P2): the refusal belonged to the agent thing, so it showed under the next conversation shown.
	it("shows a refused move under the conversation it moved only", async () => {
		function PickElsewhere(props: LocationPickerProps) {
			assert.ok(props.takes !== "choice", "a picker of one folder");
			const { value, onChange } = props;
			return (
				<button
					data-pick=""
					onClick={() => onChange?.({ machine, folder: ids.folder("/elsewhere") })}
					type="button"
				>
					{value?.folder}
				</button>
			);
		}
		const { page, session, machine } = await opened({ picker: PickElsewhere });
		const { fifth, sixth } = await subagents(page, session);
		function Switching() {
			const [shown, setShown] = useState(fifth);
			return (
				<>
					<button data-switch="" onClick={() => setShown(sixth)} type="button">
						Next
					</button>
					<SessionLocationView conversation={shown} session={session} />
				</>
			);
		}
		page.calls.refuse(AgentKind, "moveLocation", new Error("no answer"));
		page.render(<Switching />);
		await page.user.click(await page.screen.findByText("/home/box/pi"));
		await waitFor(() => assert.ok(document.querySelector("[data-error-line]")?.textContent?.includes("no answer")));
		assert.deepEqual(movesAsked(page), [{ conversation: fifth, location: { machine, folder: "/elsewhere" } }]);
		await page.user.click(await present("[data-switch]"));
		await page.loaded();
		await present("[data-pick]");
		assert.ok(document.querySelector("[data-error-line]") === null, "no refusal under the sixth");
	});
});

/** What the page asked A to move, in order: each call's arguments. */
function movesAsked(page: ComponentPage): readonly unknown[] {
	return page.calls.log.filter((call) => call.method === "moveLocation").map((call) => call.args[0]);
}

describe("where a session runs, in the picker's frame", () => {
	// The browser's `session-location.test.ts` keeps this pick on a desktop, on the real store (ERNDL-1768).
	it("moves the session and its main conversation at a pick in the phone's menu, one entry gone back over", async () => {
		const { page, session, machine } = await opened({ viewport: PHONE });
		page.render(<SessionLocationView session={session} />);
		const line = await waitFor(() => {
			const found = document.querySelector<HTMLElement>("[data-sessions-location]");
			assert.equal(found?.textContent, "slayer · ~/pi", "the line in the picker's words");
			return found!;
		});
		const before = page.moves.length;
		const at = here();
		await page.user.click(line);
		const home = await waitFor(() => {
			const found = homeRow();
			assert.ok(found?.textContent?.includes("/home/box"), "the page's Home, the home known");
			return found!;
		});
		assert.deepEqual(page.moves.slice(before), [{ kind: "push", to: at }], "the menu opened as one entry");
		await page.user.click(home);
		const moved = { machine, folder: "/home/box" };
		await waitFor(() =>
			assert.deepEqual(
				movesAsked(page),
				[{ conversation: main, location: moved }],
				"its main conversation, which moves the session's default with it (one move)",
			),
		);
		await waitFor(() =>
			assert.equal(document.querySelector("[data-sessions-location]")?.textContent, "slayer · ~", "the new place"),
		);
		await waitFor(() => assert.ok(document.querySelector("[data-command-menu]") === null, "the menu closed"));
		assert.deepEqual(page.moves.slice(before + 1), [{ kind: "traverse", to: at }], "the pick went back over it");
	});

	// The browser's `session-location.test.ts` keeps the phone's read-only sheet and its Back (ERNDL-1768).
	it("opens it whole, read only, in a popover without Configure, Escape closing it with no move (desktop)", async () => {
		const { page, session } = await opened({ reader: "viewer" });
		page.render(<SessionLocationView session={session} />);
		const line = await waitFor(() => {
			const found = document.querySelector<HTMLElement>("[data-sessions-where]");
			assert.equal(found?.textContent, "slayer · ~/pi", "the read-only line");
			return found!;
		});
		assert.ok(document.querySelector("[data-sessions-location]") === null, "no picker");
		const before = page.moves.length;
		await page.user.click(line);
		const whole = "[data-sessions-where-popup]";
		await waitFor(() =>
			assert.equal(document.querySelector(`${whole} [data-sessions-where-folder]`)?.textContent, "/home/box/pi"),
		);
		assert.match(document.querySelector(whole)?.textContent ?? "", /Machineslayer.*Folder~\/pi/, "the rows");
		await page.user.keyboard("{Escape}");
		await waitFor(() => assert.ok(document.querySelector(whole) === null, "the popover closed"));
		assert.deepEqual(page.moves.slice(before), [], "a popover moves no history");
		assert.deepEqual(movesAsked(page), [], "nothing moved");
	});

	it("as the composer's icon says where in its tooltip and moves at a pick on its page (desktop)", async () => {
		const { page, session, machine } = await opened();
		page.render(<SessionLocationView look="icon" session={session} />);
		const icon = await waitFor(() => {
			const found = document.querySelector<HTMLElement>("[data-sessions-location]");
			assert.equal(found?.getAttribute("aria-label"), "Where it works", "an icon named, no words");
			assert.equal(found?.textContent, "");
			return found!;
		});
		await page.user.hover(icon);
		await waitFor(() =>
			assert.equal(
				document.querySelector("[data-sessions-location-tip]")?.textContent,
				"slayer · ~/pi",
				"the tooltip",
			),
		);
		await page.user.click(icon);
		const home = await waitFor(() => {
			const found = homeRow();
			assert.ok(found?.textContent?.includes("/home/box"), "the page's Home, the home known");
			return found!;
		});
		await page.user.click(home);
		await waitFor(() =>
			assert.deepEqual(movesAsked(page), [{ conversation: main, location: { machine, folder: "/home/box" } }]),
		);
	});

	it("as the composer's icon without Configure says where in its tooltip and opens it whole (desktop)", async () => {
		const { page, session } = await opened({ reader: "viewer" });
		page.render(<SessionLocationView look="icon" session={session} />);
		const icon = await waitFor(() => {
			const found = document.querySelector<HTMLElement>("[data-sessions-where]");
			assert.equal(found?.getAttribute("aria-label"), "Where it runs");
			return found!;
		});
		await page.user.hover(icon);
		await waitFor(() =>
			assert.equal(
				document.querySelector("[data-sessions-location-tip]")?.textContent,
				"slayer · ~/pi",
				"the tooltip",
			),
		);
		await page.user.click(icon);
		await waitFor(() =>
			assert.equal(
				document.querySelector("[data-sessions-where-popup] [data-sessions-where-folder]")?.textContent,
				"/home/box/pi",
			),
		);
		assert.deepEqual(movesAsked(page), [], "nothing moved");
	});
});
