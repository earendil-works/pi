// Open terminal and New terminal (`side-commands.tsx`) in a page: the Terminals pane's side entry's commands, mounted as a
// session view with a side area mounts them, in its command scope. Open terminal opens the pane through that view's area;
// New terminal opens a terminal where the session works (`Terminals.open` at its location, the default size, the page's
// scheme) and shows it, also from its key (Ctrl+Shift+T here); with the session working nowhere, or for a person who may
// only watch on its machine (Read), it isn't offered. The platform is Windows here, so `mod` is Ctrl.
// roam-test: server plugins/terminals/test/terminals.server.ts

import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { idOf, type SessionId } from "@earendil-works/pi-roam/v1";
import { AgentKind } from "@earendil-works/pi-roam/v1/sessions";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import type { ComponentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { CommandScope } from "@earendil-works/pi-roam/v1/web";
import { useMachines } from "@earendil-works/pi-roam/v1/web/environments";
import { waitFor } from "@testing-library/dom";
import { openMenu, pickRow, menuRows as rows } from "../../../test/command-menu.ts";
import { ownerCalls } from "../../../test/owner-calls.node.ts";
import { onPlatform } from "../../../test/platform.ts";
import type { TerminalId } from "../contract.ts";
import { Terminals } from "../own.ts";
import { useSessionWhere } from "../session-location.ts";
import { TerminalsCommands } from "../side-commands.tsx";
import { terminalsPage } from "./terminals-page.tsx";

/** What the pane was asked to show: `undefined` for the pane where it was. */
let shown: (TerminalId | undefined)[] = [];
beforeEach(() => {
	shown = [];
});

/**
 * The view: a button to put the focus inside, where the session works and whether its machines are in (a case waits
 * for them), the pane's commands.
 */
function View({ session }: { readonly session: SessionId }) {
	const known = useSessionWhere(session);
	const machines = useMachines(session);
	return (
		<CommandScope>
			<button data-in="" type="button" />
			<output data-where="">{known.kind}</output>
			<output data-machines="">{machines.kind}</output>
			<TerminalsCommands
				conversation={ids.conversation("1")}
				open={(terminal) => void shown.push(terminal)}
				session={session}
			/>
		</CommandScope>
	);
}

/** The view's page, dark, the person's access to the session's machine `access`, with the commands' menu. */
async function openedPage(access: "use" | "read" = "use") {
	const world = await terminalsPage({
		access,
		colorScheme: "dark",
		builtIns: ["commands", "things", "transcript", "environments", "preferences", "mentions", "terminals"],
	});
	return world;
}

/** Puts the focus in the view, once where the session works is `kind`. */
async function focusAt(kind: string): Promise<void> {
	await waitFor(() => assert.equal(document.querySelector("[data-where]")?.textContent, kind));
	document.querySelector<HTMLElement>("[data-in]")?.focus();
}

/** Puts the focus in the view, once where the session works is `kind`, and runs `title` from the menu. */
async function run(page: ComponentPage, kind: string, title: string): Promise<void> {
	await focusAt(kind);
	await openMenu(page, title);
	await pickRow(page, title);
}

/** The calls of `Terminals.open`, each its arguments. */
function opens(page: ComponentPage): readonly unknown[] {
	return page.calls.log.flatMap((call) =>
		call.contract === Terminals.name && call.method === "open" ? [call.args[0]] : [],
	);
}

describe("the terminals' commands", () => {
	onPlatform("Win32");

	it("opens the Terminals pane", async () => {
		const { page, session } = await openedPage();
		page.render(<View session={session} />);
		await run(page, "somewhere", "Open terminal");
		await waitFor(() => assert.deepEqual(shown, [undefined]));
	});

	it("opens a new terminal where the session works and shows it", async () => {
		const { page, session, where } = await openedPage();
		page.render(<View session={session} />);
		await run(page, "somewhere", "New terminal");
		await waitFor(() => assert.equal(shown.length, 1));
		assert.ok(shown[0] !== undefined, "the terminal opened");
		assert.deepEqual(opens(page), [{ at: where, size: { cols: 80, rows: 24 }, scheme: "dark" }]);
	});

	it("opens a new terminal from its key", async () => {
		const { page, session } = await openedPage();
		page.render(<View session={session} />);
		await focusAt("somewhere");
		await waitFor(async () => {
			if (opens(page).length === 0) await page.user.keyboard("{Control>}{Shift>}t{/Shift}{/Control}");
			assert.equal(opens(page).length, 1);
		});
		await waitFor(() => assert.equal(shown.length, 1));
		assert.ok(shown[0] !== undefined, "the terminal opened");
	});

	it("offers no New terminal to a person who may only watch on the session's machine", async () => {
		const { page, session } = await openedPage("read");
		page.render(<View session={session} />);
		await waitFor(() => assert.equal(document.querySelector("[data-machines]")?.textContent, "ready"));
		await focusAt("somewhere");
		await openMenu(page, "Open terminal");
		assert.ok(!rows().includes("New terminal"), rows().join(", "));
	});

	it("offers no New terminal where the session works nowhere", async () => {
		const { page, session } = await openedPage();
		const places = await page.things.placesIn(session);
		const thing = places.map((place) => idOf(AgentKind, place)).find((id) => id !== undefined)!;
		await ownerCalls(AgentKind.name, { workspace: session, thing }, "moveLocation", { location: null });
		page.render(<View session={session} />);
		await focusAt("nowhere");
		await openMenu(page, "Open terminal");
		assert.ok(!rows().includes("New terminal"), rows().join(", "));
	});
});
