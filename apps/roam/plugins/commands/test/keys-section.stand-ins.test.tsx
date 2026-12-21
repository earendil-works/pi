// The keys editor's section of the person's settings (`keys-section.tsx`) on page stand-ins, over the chrome's frame
// with the commands plugin's page facet as it is here, off a Mac (Ctrl): Keyboard shortcuts is listed under "Your
// preferences" after Preferences and opened by its address (`?modal=pi.chrome.me/keys`), the editor in its pane; the
// command menu's "Change keys…" on a command opens the section there showing that command alone (the menu closed
// first, then one step), and Show all shows every command in place.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, defineFacet, plugin, Translations } from "@earendil-works/pi-roam/v1";
import { DESKTOP, ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { type Command, command, useCommand, useRegistry } from "@earendil-works/pi-roam/v1/web";
import { PageRoot } from "@earendil-works/pi-roam/v1/web/kit";
import { waitFor } from "@testing-library/dom";
import { openMenu, piKeysStandIn } from "../../../test/command-menu-rows.ts";
import { onPlatform } from "../../../test/platform.ts";
import { infoOf, pluginInfoStandIn } from "../../../test/plugin-info-stand-in.ts";
import commandsWeb from "../web.tsx";

/** The test plugin's maker and its texts. */
const tools = plugin("acme.tools");
const toolMessages = tools.messages({ en: { terminal: "New terminal" } });

const NewTerminal: Command = {
	id: tools.id("terminal"),
	title: toolMessages.message("terminal"),
	keys: ["mod+shift+t"],
};

/** The test plugin: its command, handled on every page (`Handler`), and its title. */
const toolsWeb = defineFacet((_host, self) => {
	command(self, NewTerminal);
	self.contribute(Translations, toolMessages.translations);
});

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

let page: PageStandIns | undefined;

/** Anna's page at `address`, the chrome's frame drawn. */
async function opened(address: string): Promise<PageStandIns> {
	page = await pageStandIns(
		{
			as: { person: ids.person("anna"), name: "Anna" },
			tree: { workspace: ids.workspace("pi"), kind: ids.kind("pi.things.pi"), name: "Pi" },
			serve: [piKeysStandIn(), pluginInfoStandIn([infoOf(tools.name, "Acme tools")])],
			builtIns: ["chrome", "things", "layout", "preferences"],
			facets: [
				{ name: "commands", facet: commandsWeb },
				{ name: "acme", facet: toolsWeb },
			],
			address,
			viewport: DESKTOP,
		},
		context,
	);
	page.render(<Root />);
	return page;
}

/** The element `selector` finds, once there. */
function present(selector: string): Promise<HTMLElement> {
	return waitFor(() => {
		const found = document.querySelector<HTMLElement>(selector);
		assert.ok(found !== null, `${selector} there`);
		return found;
	});
}

/** The commands the editor lists, in order. */
const listed = () =>
	Array.from(document.querySelectorAll("[data-keys-list] [data-key-command]"), (row) =>
		String(row.getAttribute("data-key-command")),
	);

describe("the keys editor's section", () => {
	onPlatform("Win32");
	afterEach(async () => {
		const done = page;
		page = undefined;
		if (done === undefined) return;
		try {
			assert.deepEqual(done.errors, []);
		} finally {
			await done.close(context);
		}
	});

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
		await openMenu(open, "New terminal");
		await open.user.click(await present(`[data-command-more="${NewTerminal.id}"]`));
		const before = open.log.moves.length;
		await open.user.click(await present("[data-command-change-keys]"));
		await waitFor(() => assert.equal(open.history.url, at(`keys/${NewTerminal.id}`)));
		assert.deepEqual(
			open.log.moves.slice(before),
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
		const shown = open.log.moves.length;
		await open.user.click(await present("[data-keys-show-all]"));
		await waitFor(() => assert.equal(open.history.url, at("keys")));
		assert.deepEqual(open.log.moves.slice(shown), [{ kind: "replace", to: at("keys") }], "in place");
		await waitFor(() => assert.ok(listed().length > 1, listed().join()));
	});
});
