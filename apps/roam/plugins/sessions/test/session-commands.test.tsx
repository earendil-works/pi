// The sessions plugin's commands (`session-commands.tsx`, `place-pages.tsx`, `move-session.tsx`) in a page,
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
import { describe, it } from "node:test";
import { defineFacet, plugin, sessionOf, Translations, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { StoredChanges } from "@earendil-works/pi-roam/v1/commands";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import type { ComponentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { type Command, CommandScope, command, useCommand } from "@earendil-works/pi-roam/v1/web";
import { fireEvent, waitFor } from "@testing-library/dom";
import { menuClosed, menuRows, openMenu, pickRow } from "../../../test/command-menu.ts";
import { piKeys } from "../../../test/pi-keys.node.ts";
import { onPlatform } from "../../../test/platform.ts";
import { present, worldPage } from "../../../test/world-page.tsx";
import { SessionWorkspace } from "../contract.ts";
import { PlacePage, SessionPlaceCommands } from "../contract.web.ts";

const acme = plugin("acme.places");
const acmeMessages = acme.messages({ en: { delete: "Delete place" } });

/** A test plugin's Delete over a place, as the coding app's Delete project… answers it. */
const DeletePlace: Command = { id: acme.id("delete"), title: acmeMessages.message("delete") };

const acmeFacet = defineFacet((_host, self) => {
	command(self, DeletePlace);
	self.contribute(Translations, acmeMessages.translations);
});

/** The view the cases focus in: New one's commands in a scope of its own, and the test plugin's Delete of Team. */
function SessionView({ team, shown }: { team: WorkspaceId; shown: WorkspaceId }) {
	useCommand(DeletePlace, () => ({ page: <PlacePage action="delete" place={team} /> }));
	return (
		<CommandScope>
			<button data-in-session="" type="button">
				in the session
			</button>
			<SessionPlaceCommands session={sessionOf(shown)} />
		</CommandScope>
	);
}

/** Pi > Team > Old one, New one, focused in New one. Editor has Move at Team and Rename in each session,
 * not Share. The archive (when asked): Gone one in Team, a place, then Fixed one in Pi. */
async function opened(
	options: { as?: "viewer" | "editor"; share?: true; keys?: StoredChanges; archive?: true; globalMove?: true } = {},
) {
	if (options.keys) await piKeys(JSON.stringify(options.keys));
	const result = await worldPage(
		{
			as: options.as ?? "editor",
			builtIns: ["commands", "sessions", "mentions", "transcript", "things", "preferences"],
			facets: [{ name: "acme-places", facet: acmeFacet }],
		},
		async ({ pi, team, place, things, role }) => {
			const old = await place("Old one", team, SessionWorkspace);
			const shown = await place("New one", team, SessionWorkspace);
			for (const [row, at] of [
				[old, 1],
				[shown, 2],
			] as const)
				await things.setFacts({
					row,
					kind: SessionWorkspace.name,
					attention: "none",
					touchedAt: ids.epochMs(at),
				});
			if (options.share) await role(shown, "admin");
			if (options.globalMove) await role(pi, "editor");
			let gone: WorkspaceId | undefined;
			if (options.archive) {
				await role(pi, "editor");
				gone = await place("Gone one", team, SessionWorkspace);
				await things.setArchived({ parent: team, workspace: gone, archived: true });
				const other = await place("A place", pi);
				await things.setArchived({ parent: pi, workspace: other, archived: true });
				const fixed = await place("Fixed one", pi, SessionWorkspace);
				await things.setArchived({ parent: pi, workspace: fixed, archived: true });
			}
			return { old, shown, gone };
		},
	);
	const { page, shown } = result;
	page.render(<SessionView team={page.team} shown={shown} />);
	await page.loaded();
	(await present("[data-in-session]")).focus();
	return result;
}

/** The calls the page made of `method` on Workspace, each the workspace it named and its args. */
function calls(page: ComponentPage, method: string): readonly unknown[] {
	return page.calls.log.flatMap((call) =>
		call.contract === "pi.things.workspace" && call.method === method
			? [{ params: call.params, args: call.args[0] }]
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
	onPlatform("Win32");

	describe("Rename session", () => {
		it("renames the session to the query typed", async () => {
			const { page, shown } = await opened();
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
				assert.deepEqual(calls(page, "setName"), [{ params: { workspace: shown }, args: { name: "Ship it" } }]),
			);
		});

		it("isn't offered without Rename, nor Archive, Delete and Move without Move at the parent", async () => {
			const { page } = await opened({ as: "viewer" });
			// Until the session's own Switch session… lists Team's (the page level's lists Global's): its handlers are mounted.
			await openMenu(page, "Switch session…");
			await pickRow(page, "Switch session…");
			await waitFor(() => assert.deepEqual(menuRows(), ["New one", "Old one"]));
			await page.user.keyboard("{Escape}{Escape}");
			await waitFor(menuClosed);
			await openMenu(page, "Switch session…");
			for (const title of ["Rename session", "Archive session", "Delete session…", "Move to project…"])
				assert.ok(!menuRows().includes(title), menuRows().join(", "));
		});

		// The security review before the release: a move changes who gets the session, so only who may share it moves it.
		it("isn't offered Move to project… without Share in the session, still Archive", async () => {
			const { page } = await opened();
			await openMenu(page, "Archive session");
			assert.ok(!menuRows().includes("Move to project…"), menuRows().join(", "));
		});
	});

	describe("Archive session", () => {
		it("archives the session through its parent's Move", async () => {
			const { page, shown } = await opened();
			await openMenu(page, "Archive session");
			await pickRow(page, "Archive session");
			await pickRow(page, "Archive “New one”");
			await waitFor(menuClosed);
			await waitFor(() =>
				assert.deepEqual(calls(page, "archiveWorkspace"), [
					{ params: { workspace: page.team }, args: { workspace: shown, archived: true } },
				]),
			);
		});
	});

	describe("Delete session…", () => {
		it("confirms once the menu closed, and removes the session through its parent's Move", async () => {
			const { page, shown } = await opened();
			await openMenu(page, "Delete session…");
			await pickRow(page, "Delete session…");
			await pickRow(page, "Delete “New one”…");
			await waitFor(() => assert.ok(document.querySelector("[data-things-confirm-go]") !== null, "the confirm"));
			menuClosed();
			await page.user.click(document.querySelector<HTMLElement>("[data-things-confirm-go]")!);
			await waitFor(() =>
				assert.deepEqual(calls(page, "removeWorkspace"), [
					{ params: { workspace: page.team }, args: { workspace: shown } },
				]),
			);
		});
	});

	describe("Move to project…", () => {
		it("opens the move dialog for the session once the menu closed", async () => {
			// Share in the session too: a move changes who gets it.
			const { page, shown } = await opened({ share: true });
			await openMenu(page, "Move to project…");
			await pickRow(page, "Move to project…");
			await waitFor(menuClosed);
			await waitFor(() => assert.ok(document.querySelector(`[data-things-move="${shown}"]`) !== null, "the dialog"));
			menuClosed();
		});
	});

	describe("Switch session…", () => {
		it("an existing shortcut for pi.sessions.switch still opens the nearby sessions", async () => {
			const { page } = await opened({ keys: { "pi.sessions.switch": { add: ["mod+j"] } } });
			await openMenu(page, "Rename session");
			await waitFor(() => assert.ok(texts().includes("Switch session…Ctrl+J")));
			await page.user.keyboard("{Escape}");
			await waitFor(menuClosed);
			await page.user.keyboard("{Control>}j{/Control}");
			await waitFor(() => assert.deepEqual(menuRows(), ["New one", "Old one"]));
		});

		it("keeps the Change session search term and priority alongside direct title results", async () => {
			const { page } = await opened();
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
			const { page, old } = await opened();
			// Once the session's own handlers are mounted (the page level's Switch session… lists Global's).
			await openMenu(page, "Rename session");
			await pickRow(page, "Switch session…");
			await waitFor(() => assert.deepEqual(menuRows(), ["New one", "Old one"]));
			const before = page.moves.length;
			await pickRow(page, "Old one");
			await waitFor(menuClosed);
			await waitFor(() => assert.ok(page.moves.slice(before).some((move) => move.to.includes(old))));
		});
	});

	describe("session titles", () => {
		it("opens a session directly from the root menu and follows title changes", async () => {
			const { page, old } = await opened();
			await openMenu(page, "Rename session");
			const input = document.querySelector<HTMLInputElement>("[data-command-menu] input")!;
			await page.user.type(input, "old");
			await waitFor(() => assert.ok(menuRows().includes("Old one")));
			await page.things.renameWorkspace({ workspace: old, name: "Café schedule" });
			await waitFor(() => assert.ok(!menuRows().includes("Old one")));
			// The title list is warm. A command matches immediately during the pause, and the final query
			// gets its own results without waiting on the intermediate keystrokes.
			fireEvent.input(input, { target: { value: "ne" } });
			assert.ok(menuRows().includes("Rename session"));
			assert.ok(!menuRows().includes("New one"));
			fireEvent.input(input, { target: { value: "cafe sch" } });
			const before = page.moves.length;
			await pickRow(page, "Café schedule");
			await waitFor(menuClosed);
			await waitFor(() => assert.ok(page.moves.slice(before).some((move) => move.to.includes(old))));
		});
	});

	describe("Restore session…", () => {
		it("lists the archived sessions below Global, each in its place, and restores a pick through its place's Move", async () => {
			const { page, gone } = await opened({ archive: true });
			await openMenu(page, "Restore session…");
			await pickRow(page, "Restore session…");
			await waitFor(() =>
				assert.deepEqual(texts(), ["Fixed one", "Gone onein Team"], "sessions only, newest first"),
			);
			const before = page.moves.length;
			await pickRow(page, "Gone one");
			await waitFor(menuClosed);
			await waitFor(() =>
				assert.deepEqual(calls(page, "archiveWorkspace"), [
					{ params: { workspace: page.team }, args: { workspace: gone, archived: false } },
				]),
			);
			await waitFor(() => assert.ok(page.moves.slice(before).some((move) => move.to.includes(gone!))));
		});
	});

	describe("Delete", () => {
		it("closes the menu, then confirms on an entry of its own, and removes the place through its parent's Move", async () => {
			const { page } = await opened({ globalMove: true });
			await openMenu(page, "Delete place");
			await pickRow(page, "Delete place");
			const before = page.moves.length;
			await pickRow(page, "Delete “Team”…");
			await waitFor(() => assert.ok(document.querySelector("[data-things-confirm-go]") !== null, "the confirm"));
			menuClosed();
			assert.deepEqual(
				page.moves.slice(before).map(({ kind }) => kind),
				["traverse", "push"],
				"the menu's entry left, the confirm's own pushed",
			);
			await page.user.click(document.querySelector<HTMLElement>("[data-things-confirm-go]")!);
			await waitFor(() =>
				assert.deepEqual(calls(page, "removeWorkspace"), [
					{ params: { workspace: page.pi }, args: { workspace: page.team } },
				]),
			);
		});
	});
});
