// The sessions plugin's commands (`session-commands.tsx`, `place-pages.tsx`, `move-session.tsx`) on page stand-ins,
// with the commands plugin's and the sessions plugin's real page facets, run from the command menu with the focus in a
// view showing a session (`SessionPlaceCommands` in a command scope of its own, as the session frame and the session
// view mount it): Rename session shows a page whose query is the new name, a pick renaming the session through its
// Rename; Archive session a page with one choice archiving it through its parent's Move; Delete session… a page with
// one choice, confirmed, removing it through its parent's Move; Move to project… opens the move dialog once the menu
// closed (Move at the parent and Share in the session); a reader without Rename, without Move at the parent or without
// Share in the session isn't offered them; Switch
// session… lists the sessions beside it, newest activity first, the one shown checked, a pick opening one; Restore
// session… (at the page level) lists the archived sessions below Global, each in its place, a pick restoring it through
// its place's Move and opening it; a page answering Delete closes the menu, confirms on an entry of its own and removes
// the place through its parent's Move. The platform is Windows here, so `mod` is Ctrl.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	defineFacet,
	Pi,
	plugin,
	sessionOf,
	Translations,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import type { StoredChanges } from "@earendil-works/pi-roam/v1/commands";
import { ids, Place } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns, type StandInPlace } from "@earendil-works/pi-roam/v1/testing/page";
import { type Command, CommandScope, command, useCommand } from "@earendil-works/pi-roam/v1/web";
import { fireEvent, waitFor } from "@testing-library/dom";
import { menuClosed, menuRows, openMenu, pickRow, piKeysStandIn } from "../../../test/command-menu-rows.ts";
import { onPlatform } from "../../../test/platform.ts";
import { SessionWorkspace } from "../contract.ts";
import { PlacePage, SessionPlaceCommands } from "../contract.web.ts";

const PI = ids.workspace("pi");
const TEAM = ids.workspace("team");
const OLD = ids.workspace("old-one");
const NEW = ids.workspace("new-one");
const GONE = ids.workspace("gone-one");
const FIXED = ids.workspace("fixed-one");

/** A session right below Team, last touched at `at`, the reader with `ticks` there. */
const session = (workspace: WorkspaceId, name: string, at: number, ticks: StandInPlace["ticks"]): StandInPlace => ({
	workspace,
	kind: SessionWorkspace.name,
	name,
	facts: { touchedAt: ids.epochMs(at) },
	ticks,
});

/** Pi > Team > Old one, New one: the reader with `teamTicks` at Team, `sessionTicks` at New one. */
function tree(teamTicks: StandInPlace["ticks"], sessionTicks: StandInPlace["ticks"]): StandInPlace {
	return {
		workspace: PI,
		kind: Pi.name,
		name: "Root",
		archived: ARCHIVED,
		children: [
			{
				workspace: TEAM,
				kind: Place.name,
				name: "Team",
				role: "viewer",
				ticks: teamTicks,
				children: [session(OLD, "Old one", 1, []), session(NEW, "New one", 2, sessionTicks)],
			},
		],
	};
}

/** Global's archive list: Gone one archived in Team, Fixed one in Pi, and a place. */
const ARCHIVED: StandInPlace["archived"] = [
	{ workspace: FIXED, kind: SessionWorkspace.name, name: "Fixed one", parent: PI, archivedAt: ids.epochMs(9) },
	{ workspace: TEAM, kind: Place.name, name: "A place", parent: PI, archivedAt: ids.epochMs(7) },
	{ workspace: GONE, kind: SessionWorkspace.name, name: "Gone one", parent: TEAM, archivedAt: ids.epochMs(5) },
];

const acme = plugin("acme.places");
const acmeMessages = acme.messages({ en: { delete: "Delete place" } });

/** A test plugin's Delete over a place, as the coding app's Delete project… answers it. */
const DeletePlace: Command = { id: acme.id("delete"), title: acmeMessages.message("delete") };

const acmeFacet = defineFacet((_host, self) => {
	command(self, DeletePlace);
	self.contribute(Translations, acmeMessages.translations);
});

/** The view the cases focus in: New one's commands in a scope of its own, and the test plugin's Delete of Team. */
function SessionView() {
	useCommand(DeletePlace, () => ({ page: <PlacePage action="delete" place={TEAM} /> }));
	return (
		<CommandScope>
			<button data-in-session="" type="button">
				in the session
			</button>
			<SessionPlaceCommands session={sessionOf(NEW)} />
		</CommandScope>
	);
}

/** The page with the view drawn and focused, the reader with the ticks given; Workspace's calls answered. */
async function opened(
	options: {
		readonly teamTicks?: StandInPlace["ticks"];
		readonly sessionTicks?: StandInPlace["ticks"];
		readonly keys?: StoredChanges;
	} = {},
): Promise<PageStandIns> {
	const opening = await pageStandIns(
		{
			tree: tree(options.teamTicks ?? ["move"], options.sessionTicks ?? ["rename"]),
			builtIns: ["commands", "sessions", "mentions", "transcript", "things", "preferences"],
			facets: [{ name: "acme-places", facet: acmeFacet }],
			serve: [piKeysStandIn(options.keys)],
			answers: ({ method }) =>
				method === "setName"
					? null
					: method === "archiveWorkspace"
						? { archived: true }
						: method === "removeWorkspace"
							? null
							: undefined,
		},
		context,
	);
	opening.render(<SessionView />);
	const button = await waitFor(() => {
		const found = document.querySelector<HTMLElement>("[data-in-session]");
		assert.ok(found !== null, "the view");
		return found;
	});
	button.focus();
	return opening;
}

/** The calls the page made of `method` on Workspace, each the workspace it named and its args. */
function calls(page: PageStandIns, method: string): readonly unknown[] {
	return page.log.calls.flatMap((call) =>
		call.contract === "pi.things.workspace" && call.method === method
			? [{ workspace: call.params.workspace, args: call.args }]
			: [],
	);
}

/** The rows' whole texts: a title and its hint. */
function texts(): readonly string[] {
	return Array.from(document.querySelectorAll("[data-command-menu] [data-command-row]"), (row) =>
		String(row.textContent),
	);
}

describe("the sessions' commands", () => {
	let page: PageStandIns | undefined;
	onPlatform("Win32");
	afterEach(async () => {
		const done = page;
		page = undefined;
		try {
			assert.deepEqual(done?.errors, []);
		} finally {
			await done?.close(context);
		}
	});

	describe("Rename session", () => {
		it("renames the session to the query typed", async () => {
			page = await opened();
			await openMenu(page, "Rename session");
			await pickRow(page, "Rename session");
			await waitFor(() =>
				assert.equal(document.querySelector("[data-command-group]")?.textContent, "New name for “New one”"),
			);
			assert.deepEqual(menuRows(), [], "no choice before a name is typed");
			await page.user.type(document.querySelector<HTMLElement>("[data-command-menu] input")!, "Ship it");
			await pickRow(page, "Rename to “Ship it”");
			await waitFor(menuClosed);
			await waitFor(() =>
				assert.deepEqual(calls(page!, "setName"), [{ workspace: NEW, args: { name: "Ship it" } }]),
			);
		});

		it("isn't offered without Rename, nor Archive, Delete and Move without Move at the parent", async () => {
			page = await opened({ teamTicks: [], sessionTicks: [] });
			// Until the session's own Switch session… lists Team's (the page level's lists Global's): its handlers are mounted.
			await waitFor(async () => {
				await openMenu(page!, "Switch session…");
				await pickRow(page!, "Switch session…");
				const shown = await waitFor(menuRows).catch(() => []);
				await page!.user.keyboard("{Escape}{Escape}");
				assert.deepEqual(shown, ["New one", "Old one"]);
			});
			await openMenu(page, "Switch session…");
			for (const title of ["Rename session", "Archive session", "Delete session…", "Move to project…"])
				assert.ok(!menuRows().includes(title), menuRows().join(", "));
		});

		// The security review before the release: a move changes who gets the session, so only who may share it moves it.
		it("isn't offered Move to project… without Share in the session, still Archive", async () => {
			page = await opened();
			await openMenu(page, "Archive session");
			assert.ok(!menuRows().includes("Move to project…"), menuRows().join(", "));
		});
	});

	describe("Archive session", () => {
		it("archives the session through its parent's Move", async () => {
			page = await opened();
			await openMenu(page, "Archive session");
			await pickRow(page, "Archive session");
			await pickRow(page, "Archive “New one”");
			await waitFor(menuClosed);
			await waitFor(() =>
				assert.deepEqual(calls(page!, "archiveWorkspace"), [
					{ workspace: TEAM, args: { workspace: NEW, archived: true } },
				]),
			);
		});
	});

	describe("Delete session…", () => {
		it("confirms once the menu closed, and removes the session through its parent's Move", async () => {
			page = await opened();
			await openMenu(page, "Delete session…");
			await pickRow(page, "Delete session…");
			await pickRow(page, "Delete “New one”…");
			await waitFor(() => assert.ok(document.querySelector("[data-things-confirm-go]") !== null, "the confirm"));
			menuClosed();
			await page.user.click(document.querySelector<HTMLElement>("[data-things-confirm-go]")!);
			await waitFor(() =>
				assert.deepEqual(calls(page!, "removeWorkspace"), [{ workspace: TEAM, args: { workspace: NEW } }]),
			);
		});
	});

	describe("Move to project…", () => {
		it("opens the move dialog for the session once the menu closed", async () => {
			// Share in the session too: a move changes who gets it.
			page = await opened({ sessionTicks: ["rename", "share"] });
			await openMenu(page, "Move to project…");
			await pickRow(page, "Move to project…");
			await waitFor(menuClosed);
			await waitFor(() => assert.ok(document.querySelector(`[data-things-move="${NEW}"]`) !== null, "the dialog"));
			menuClosed();
		});
	});

	describe("Switch session…", () => {
		it("an existing shortcut for pi.sessions.switch still opens the nearby sessions", async () => {
			page = await opened({ keys: { "pi.sessions.switch": { add: ["mod+j"] } } });
			await openMenu(page, "Rename session");
			await waitFor(() => assert.ok(texts().includes("Switch session…Ctrl+J")));
			await page.user.keyboard("{Escape}");
			await waitFor(menuClosed);
			await page.user.keyboard("{Control>}j{/Control}");
			await waitFor(() => assert.deepEqual(menuRows(), ["New one", "Old one"]));
		});

		it("keeps the Change session search term and priority alongside direct title results", async () => {
			page = await opened();
			await openMenu(page, "Rename session");
			const input = document.querySelector<HTMLInputElement>("[data-command-menu] input")!;
			await page.user.type(input, "session");
			assert.equal(menuRows()[0], "Switch session…");
			await page.user.clear(input);
			await page.user.type(input, "change session");
			assert.equal(menuRows()[0], "Switch session…");
			await page.user.keyboard("{Enter}");
			await waitFor(() => assert.deepEqual(menuRows(), ["New one", "Old one"]));
		});

		it("lists the sessions beside it, newest first, the one shown checked, and a pick opens one", async () => {
			page = await opened();
			// Once the session's own handlers are mounted (the page level's Switch session… lists Global's).
			await openMenu(page, "Rename session");
			await pickRow(page, "Switch session…");
			await waitFor(() => assert.deepEqual(menuRows(), ["New one", "Old one"]));
			const before = page.log.moves.length;
			await pickRow(page, "Old one");
			await waitFor(menuClosed);
			await waitFor(() => assert.ok(page!.log.moves.slice(before).some((move) => move.to.includes(OLD))));
		});
	});

	describe("session titles", () => {
		it("opens a session directly from the root menu and follows title changes", async () => {
			page = await opened();
			await openMenu(page, "Rename session");
			const input = document.querySelector<HTMLInputElement>("[data-command-menu] input")!;
			await page.user.type(input, "old");
			await waitFor(() => assert.ok(menuRows().includes("Old one")));
			page.behavior.rename(OLD, "Café schedule");
			await waitFor(() => assert.ok(!menuRows().includes("Old one")));
			// The title list is warm. A command matches immediately during the pause, and the final query
			// gets its own results without waiting on the intermediate keystrokes.
			fireEvent.input(input, { target: { value: "ne" } });
			assert.ok(menuRows().includes("Rename session"));
			assert.ok(!menuRows().includes("New one"));
			fireEvent.input(input, { target: { value: "cafe sch" } });
			const before = page.log.moves.length;
			await pickRow(page, "Café schedule");
			await waitFor(menuClosed);
			await waitFor(() => assert.ok(page!.log.moves.slice(before).some((move) => move.to.includes(OLD))));
		});
	});

	describe("Restore session…", () => {
		it("lists the archived sessions below Global, each in its place, and restores a pick through its place's Move", async () => {
			page = await opened();
			await openMenu(page, "Restore session…");
			await pickRow(page, "Restore session…");
			await waitFor(() =>
				assert.deepEqual(texts(), ["Fixed one", "Gone onein Team"], "sessions only, newest first"),
			);
			const before = page.log.moves.length;
			await pickRow(page, "Gone one");
			await waitFor(menuClosed);
			await waitFor(() =>
				assert.deepEqual(calls(page!, "archiveWorkspace"), [
					{ workspace: TEAM, args: { workspace: GONE, archived: false } },
				]),
			);
			await waitFor(() => assert.ok(page!.log.moves.slice(before).some((move) => move.to.includes(GONE))));
		});
	});

	describe("Delete", () => {
		it("closes the menu, then confirms on an entry of its own, and removes the place through its parent's Move", async () => {
			page = await opened();
			await openMenu(page, "Delete place");
			await pickRow(page, "Delete place");
			const before = page.log.moves.length;
			await pickRow(page, "Delete “Team”…");
			await waitFor(() => assert.ok(document.querySelector("[data-things-confirm-go]") !== null, "the confirm"));
			menuClosed();
			assert.deepEqual(
				page.log.moves.slice(before).map(({ kind }) => kind),
				["traverse", "push"],
				"the menu's entry left, the confirm's own pushed",
			);
			await page.user.click(document.querySelector<HTMLElement>("[data-things-confirm-go]")!);
			await waitFor(() =>
				assert.deepEqual(calls(page!, "removeWorkspace"), [{ workspace: PI, args: { workspace: TEAM } }]),
			);
		});
	});
});
