// The keys editor's section of the person's settings (`keys-section.tsx`) in a page of its own, over the chrome's frame
// with the commands plugin's page facet as it is here, off a Mac (Ctrl): Keyboard shortcuts is listed under "Your
// preferences" after Preferences and opened by its address (`?modal=pi.chrome.me/keys`), the editor in its pane; the
// command menu's "Change keys…" on a command opens the section there showing that command alone (the menu closed
// first, then one step), and Show all shows every command in place.
// roam-test: plugins test/plugins/keys-tools

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { useCommand, useRegistry } from "@earendil-works/pi-roam/v1/web";
import { PageRoot } from "@earendil-works/pi-roam/v1/web/kit";
import { waitFor } from "@testing-library/dom";
import { openMenu } from "../../../test/command-menu.ts";
import { onPlatform } from "../../../test/platform.ts";
import keysTools, { NewTerminal } from "../../../test/plugins/keys-tools/web.tsx";
import { here, present } from "../../../test/world-page.tsx";

/** New terminal's handler, page-wide, so the command menu offers it. */
function Handler() {
	useCommand(NewTerminal, () => {});
	return null;
}

/** The page's root as the chrome draws it, and the handler beside it. */
function Root() {
	const Frame = useRegistry(PageRoot);
	return (
		<>
			<Handler />
			{Frame === undefined ? null : <Frame />}
		</>
	);
}

/** The person's settings at `piece`, over home. */
const at = (piece: string) => `/?modal=pi.chrome.me/${piece}`;

/** Anna's page at `address`, the chrome's frame drawn. */
async function opened(address: string) {
	const page = await componentPage({
		builtIns: ["chrome", "things", "layout", "preferences", "commands"],
		facets: [{ name: "keys-tools", facet: keysTools }],
		address,
	});
	page.render(<Root />);
	return page;
}

/** The commands the editor lists, in order. */
const listed = () =>
	Array.from(document.querySelectorAll("[data-keys-list] [data-key-command]"), (row) =>
		String(row.getAttribute("data-key-command")),
	);

describe("the keys editor's section", () => {
	onPlatform("Win32");
	it("is listed under Your preferences after Preferences, and its address opens it with the editor", async () => {
		await opened(at("keys"));
		await present(`[data-me-shown="keys"] [data-keys-editor] [data-key-command="${NewTerminal.id}"]`);
		const group = document.querySelector('[data-me-section="keys"]')?.closest("[data-me] nav > div");
		assert.deepEqual(
			Array.from(group?.querySelectorAll<HTMLElement>("[data-me-section]") ?? [], (link) => link.dataset.meSection),
			["preferences", "keys"],
		);
		assert.equal(group?.firstElementChild?.textContent, "Your preferences");
		const link = await present('[data-me-section="keys"]');
		assert.equal(link.textContent, "Keyboard shortcuts");
		assert.equal(link.getAttribute("aria-current"), "page", "the section shown");
		assert.equal(document.querySelector("[data-me] h3")?.textContent, "Keyboard shortcuts", "its pane's heading");
	});

	it("opens from the command menu's Change keys… on that command alone; Show all shows every one in place", async () => {
		const open = await opened("/");
		await present("[data-account]");
		// Every command there is: one that comes late moves the menu's rows.
		await open.loaded();
		await openMenu(open, "New terminal");
		await open.user.click(await present(`[data-command-more="${NewTerminal.id}"]`));
		const before = open.moves.length;
		await open.user.click(await present("[data-command-change-keys]"));
		await waitFor(() => assert.equal(here(), at(`keys/${NewTerminal.id}`)));
		assert.deepEqual(
			open.moves.slice(before),
			[
				{ kind: "traverse", to: "/" },
				{ kind: "push", to: at(`keys/${NewTerminal.id}`) },
			],
			"the menu's entry left, then one step",
		);
		assert.ok(document.querySelector("[data-command-menu]") === null, "the menu closed");
		await present(`[data-keys-only="${NewTerminal.id}"]`);
		await waitFor(() => assert.deepEqual(listed(), [NewTerminal.id]));
		// One command shown: only its plugin's info held (Astra, post-landing review of 1c-2).
		const infos = () => open.frames.holds().filter(({ contract }) => contract === "pi.things.plugin-info");
		assert.deepEqual(
			infos().map(({ params }) => params),
			[JSON.stringify({ name: NewTerminal.id.slice(0, NewTerminal.id.lastIndexOf(".")) })],
		);
		const shown = open.moves.length;
		await open.user.click(await present("[data-keys-show-all]"));
		await waitFor(() => assert.equal(here(), at("keys")));
		assert.deepEqual(open.moves.slice(shown), [{ kind: "replace", to: at("keys") }], "in place");
		await waitFor(() => assert.ok(listed().length > 1, listed().join()));
	});
});
