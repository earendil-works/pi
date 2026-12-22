// The keys editor (`keys-editor.tsx`, `command-list.tsx`, `command-keys.tsx`, `key-recorder.tsx`, `keys-json.tsx`,
// `editor-rows.ts`) on page stand-ins, off a Mac (Ctrl), a test plugin's commands declared and the Pi's file's change
// contributed as `KeyRules` would: what the person changed is summed up above the commands (nothing when nothing is);
// every command is listed under its plugin's title, by title, with its keys, their args and where each comes from
// unless a default (From this Pi, Yours), the keys past three folded, a key also on another command says so, and a person's entry for a command no plugin declares has a
// row of its own in a group last; an owner is told how the Pi's file stands (broken, entries skipped); the search
// reads titles, or a key pressed; + records a key (two steps within a second) while the dispatcher runs nothing, with
// its args picked from the defaults' (one over a default of the same key replacing it),
// Escape cancels and a key typed by name is added; × on yours takes it out of `add`, × on a default or the Pi's puts it
// in `remove`, Restore and Reset undo; the tools' menu's Edit as JSON checks before it saves; Import shows what changes
// before Replace; for one command alone it shows that one, Show all asking for every one; on a phone a tap opens a
// command's sheet. Its section in the person's settings, and the menu's "Change keys…": `keys-section.stand-ins.test.tsx`.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
	allow,
	constant,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	type FacetSelf,
	int,
	opt,
	plugin,
	type Schema,
	Translations,
} from "@earendil-works/pi-roam/v1";
import { MyPreferences } from "@earendil-works/pi-roam/v1/preferences";
import { DESKTOP, ids, PHONE, type Viewport } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns, type StandIn } from "@earendil-works/pi-roam/v1/testing/page";
import { type Command, command, useCommand } from "@earendil-works/pi-roam/v1/web";
import { KeyRules } from "@earendil-works/pi-roam/v1/web/kit";
import { fireEvent, waitFor } from "@testing-library/dom";
import { useState } from "react";
import { onPlatform } from "../../../test/platform.ts";
import { infoOf, pluginInfoStandIn } from "../../../test/plugin-info-stand-in.ts";
import { KeysEditor } from "../keys-editor.tsx";
import { Keys, type KeysLayerStatus, PiKeysFile, type StoredChanges } from "../own.ts";

/** The test plugin's maker and its texts. */
const tools = plugin("acme.tools");
const toolMessages = tools.messages({
	en: { terminal: "New terminal", clear: "Clear screen", find: "Find", save: "Save all", slot: "Go to slot" },
});

const NewTerminal: Command = {
	id: tools.id("terminal"),
	title: toolMessages.message("terminal"),
	keys: ["mod+shift+t"],
};
// Written `ctrl`, where New terminal's is `mod`: off a Mac one press, so one key for the conflicts and the search.
const Clear: Command = { id: tools.id("clear"), title: toolMessages.message("clear"), keys: ["ctrl+shift+t"] };
const Find: Command = { id: tools.id("find"), title: toolMessages.message("find") };
const Save: Command = { id: tools.id("save"), title: toolMessages.message("save") };
// Its args a slot, 1 to 5, or none (it asks), as Go to tab's: five keys, each handing its number.
const Slot: Command<number | undefined> = {
	id: tools.id("slot"),
	title: toolMessages.message("slot"),
	args: opt(int({ min: 1, max: 5 })) as unknown as Schema<number | undefined>,
	keys: Array.from({ length: 5 }, (_, at) => ({ key: `mod+${at + 1}`, args: at + 1 })),
};

/** What New terminal's handler ran. */
const ran: string[] = [];

/** The test plugin: its commands, its title, the Pi's file giving Find Ctrl+F and the device policy's Save all Ctrl+S. */
const toolsWeb = defineFacet((_host, self: FacetSelf) => {
	for (const each of [NewTerminal, Clear, Find, Save]) command(self, each);
	command(self, Slot);
	self.contribute(KeyRules, {
		admin: new Map([[Save.id, { add: ["mod+s"] }]]),
		pi: new Map([[Find.id, { add: ["mod+f"] }]]),
		person: new Map(),
	});
	self.contribute(Translations, toolMessages.translations);
});

/** New terminal's handler, page-wide: a press of its key outside the editor's field runs it. */
function Handler() {
	useCommand(NewTerminal, () => void ran.push(NewTerminal.id));
	return null;
}

/** What Show all asked, in order. */
const showAll: string[] = [];

/** The editor as its section draws it, for every command or `only` alone, a control outside it to press keys on. */
function Page({ only }: { readonly only: string | undefined }) {
	const [focus] = useState(() => <button data-outside="" type="button" />);
	return (
		<>
			{focus}
			<Handler />
			<KeysEditor onShowAll={() => void showAll.push("all")} only={only} />
		</>
	);
}

/** A file whose reading fails. */
class Unreadable extends File {
	override text(): Promise<string> {
		return Promise.reject(new Error("unreadable"));
	}
}

/** A file whose reading waits until the test finishes it. */
class Slow extends File {
	readonly #read = Promise.withResolvers<string>();
	finish(): void {
		void super.text().then((text) => this.#read.resolve(text));
	}
	override text(): Promise<string> {
		return this.#read.promise;
	}
}

let page: PageStandIns | undefined;

/** The files as their owners see them: the Pi's layer standing as `pi`, the device policy's as `admin`. */
function piFile(pi: KeysLayerStatus, admin: KeysLayerStatus = { kind: "absent" }): StandIn {
	return {
		serve: (host) =>
			host.serve(PiKeysFile, () => ({ layers: constant({ admin, pi }) }), { admit: () => constant(allow({})) }),
	};
}

async function opened(
	entries: StoredChanges = {},
	viewport: Viewport = DESKTOP,
	serve: readonly StandIn[] = [],
	only?: string,
): Promise<PageStandIns> {
	page = await pageStandIns(
		{
			// The tools plugin titled by its manifest, as everyone sees it.
			serve: [pluginInfoStandIn([infoOf(tools.name, "Acme tools")]), ...serve],
			as: { person: ids.person("anna"), name: "Anna", owner: true },
			builtIns: ["things", "preferences"],
			facets: [{ name: "acme-tools", facet: toolsWeb }],
			preferences: [[Keys, entries]],
			viewport,
		},
		context,
	);
	page.render(<Page only={only} />);
	return page;
}

/** Waits until the editor lists its commands. */
async function listsCommands(): Promise<void> {
	await waitFor(() => found(`[data-keys-editor] [data-key-command="${Save.id}"]`));
}

/** Opens the tools' menu and picks the item `selector` names, once the menu is open. */
async function tool(open: PageStandIns, selector: string): Promise<void> {
	await open.user.click(found("[data-keys-tools]"));
	await open.user.click(await waitFor(() => found(`[data-keys-tools-popup] ${selector}`)));
}

/** The plugins' headings over their commands, in order, each with its commands. */
function groups(): readonly (readonly [string, readonly string[]])[] {
	return Array.from(document.querySelectorAll<HTMLElement>("[data-keys-group]"), (group) => [
		String(group.dataset.keysGroup),
		Array.from(group.querySelectorAll("[data-key-command]"), (row) => String(row.getAttribute("data-key-command"))),
	]);
}

function found(selector: string, within: ParentNode = document): HTMLElement {
	const element = within.querySelector<HTMLElement>(selector);
	if (element === null) throw new Error(`nothing at ${selector}`);
	return element;
}

/** A command's row's text, by line: its title and plugin, then each key line. */
function rowOf(command: string): string {
	return found(`[data-keys-list] [data-key-command="${command}"]`).textContent ?? "";
}

/** The commands listed, in order. */
function listed(): readonly string[] {
	return Array.from(document.querySelectorAll("[data-keys-list] [data-key-command]"), (row) =>
		String(row.getAttribute("data-key-command")),
	);
}

/** The values written to the person's entries, in order. */
function written(open: PageStandIns): readonly unknown[] {
	return open.log.calls
		.filter((call) => call.contract === MyPreferences.name && call.method === "set")
		.map((call) => (call.args as { readonly value: unknown }).value);
}

describe("the keys editor", () => {
	onPlatform("Win32");
	afterEach(async () => {
		const done = page;
		page = undefined;
		ran.length = 0;
		showAll.length = 0;
		if (done === undefined) return;
		try {
			assert.deepEqual(done.errors, []);
		} finally {
			await done.close(context);
		}
	});

	it("sums up the person's changes above the commands, and says nothing when nothing changed", async () => {
		await opened({ [NewTerminal.id]: { add: ["mod+t"] }, "acme.gone.cmd": { add: ["mod+g"] } });
		await waitFor(() => assert.equal(found("[data-keys-summary]").textContent, "2 commands changed by you"));
		assert.deepEqual(page!.errors, []);
		await page!.close(context);
		page = undefined;
		await opened();
		await waitFor(() => found(`[data-key-command="${Save.id}"]`));
		assert.ok(document.querySelector("[data-keys-summary]") === null, "nothing changed, nothing said");
	});

	it("lists every command under its plugin's title, by title, with its keys and where each comes from", async () => {
		await opened({ [NewTerminal.id]: { add: ["mod+t"] }, "acme.gone.cmd": { add: ["mod+g"] } });
		await listsCommands();
		await waitFor(() => assert.ok(rowOf(NewTerminal.id).includes("Ctrl+TYours")));
		assert.equal(
			rowOf(NewTerminal.id),
			"New terminalCtrl+TYoursCtrl+Shift+TAlso on: Clear screenReset",
			"the person's key first, the default after (saying nothing of where); the shared key says where else",
		);
		assert.ok(rowOf(Find.id).startsWith("FindCtrl+FFrom this Pi"), rowOf(Find.id));
		assert.ok(rowOf(Save.id).startsWith("Save allCtrl+SFrom device policy"), rowOf(Save.id));
		assert.ok(rowOf("acme.gone.cmd").startsWith("acme.gone.cmdReset"), rowOf("acme.gone.cmd"));
		assert.equal(found('[data-key-reset="acme.gone.cmd"]').ariaLabel, "Reset shortcuts for acme.gone.cmd");
		const acme = groups().find(([heading]) => heading === "Acme tools");
		assert.deepEqual(
			acme?.[1],
			[Clear.id, Find.id, Slot.id, NewTerminal.id, Save.id],
			"the plugin's commands, by title",
		);
		assert.deepEqual(groups().at(-1), ["Not provided by any plugin", ["acme.gone.cmd"]], "an unknown entry last");
	});

	it("tells an owner a file that can't be read, and whether its last good keys apply", async () => {
		const unreadable: KeysLayerStatus = {
			kind: "unreadable",
			paths: ["/pi/keybindings.json"],
			problems: ["not valid JSON at line 1, column 2"],
			held: true,
		};
		await opened({}, DESKTOP, [piFile(unreadable)]);
		await listsCommands();
		await waitFor(() =>
			assert.equal(
				found("[data-keys-editor] [data-error-line]").textContent,
				"/pi/keybindings.json can't be read: not valid JSON at line 1, column 2. Its last good keys are in effect.",
			),
		);
	});

	// Astra, code review: a bad edit after a good file (kept, nothing skipped) showed nothing at all.
	it("tells an owner a file whose newest edit can't be used, its last good keys in effect", async () => {
		const pi: KeysLayerStatus = { kind: "read", paths: ["/pi/keybindings.json"], kept: true, skipped: {} };
		await opened({}, DESKTOP, [piFile(pi)]);
		await listsCommands();
		await waitFor(() =>
			assert.equal(
				found("[data-keys-editor] [data-error-line]").textContent,
				"/pi/keybindings.json has an edit that can't be used; its last good keys are in effect.",
			),
		);
	});

	it("tells an owner the entries a file skips, the device policy's too", async () => {
		const pi: KeysLayerStatus = {
			kind: "read",
			paths: ["/pi/keybindings.json"],
			kept: false,
			skipped: { [Save.id]: "no key" },
		};
		const admin: KeysLayerStatus = { kind: "read", paths: ["/etc/pi/keybindings.json"], kept: false, skipped: {} };
		await opened({}, DESKTOP, [piFile(pi, admin)]);
		await listsCommands();
		await waitFor(() =>
			assert.equal(
				found("[data-keys-editor] [data-error-line]").textContent,
				"The keys for Save all in /pi/keybindings.json are skipped: no key",
			),
		);
	});

	it("searches by title, and by a key pressed", async () => {
		const open = await opened();
		await listsCommands();
		await open.user.type(found('[data-keys-search="words"]'), "clear");
		await waitFor(() => assert.deepEqual(listed(), [Clear.id]));
		await open.user.click(found("[data-keys-by-keys]"));
		const field = found('[data-keys-search="keys"]') as HTMLInputElement;
		assert.ok(document.activeElement === field, "the field records");
		await open.user.keyboard("{Control>}{Shift>}t{/Shift}{/Control}");
		await waitFor(() => assert.equal(field.value, "mod+shift+t"));
		assert.deepEqual(
			listed()
				.filter((id) => id.startsWith("acme.tools."))
				.sort(),
			[Clear.id, NewTerminal.id].sort(),
		);
		assert.deepEqual(ran, [], "the press searched, no command ran");
	});

	it("records a key while the dispatcher runs nothing, two steps within a second, and adds it", async () => {
		const open = await opened();
		await waitFor(() => found("[data-outside]"));
		found("[data-outside]").focus();
		await open.user.keyboard("{Control>}{Shift>}t{/Shift}{/Control}");
		await waitFor(() => assert.deepEqual(ran, [NewTerminal.id], "outside the field the key runs its command"));
		ran.length = 0;
		await listsCommands();
		await open.user.click(found(`[data-key-add="${Save.id}"]`));
		const field = found("[data-key-input]") as HTMLInputElement;
		assert.ok(document.activeElement === field, "the field has the focus");
		await open.user.keyboard("{Control>}{Shift>}t{/Shift}{/Control}");
		await waitFor(() => assert.equal(field.value, "mod+shift+t"));
		assert.deepEqual(ran, [], "recorded, not run");
		await open.user.keyboard("{Control>}k{/Control}");
		await waitFor(() => assert.equal(field.value, "mod+shift+t mod+k", "a press within a second is the second step"));
		// A field opened again starts a new key.
		await open.user.click(found("[data-key-cancel]"));
		await open.user.click(found(`[data-key-add="${Save.id}"]`));
		const again = found("[data-key-input]") as HTMLInputElement;
		await open.user.keyboard("{Control>}k{/Control}");
		await waitFor(() => assert.equal(again.value, "mod+k"));
		await open.user.keyboard("s");
		await waitFor(() => assert.equal(again.value, "mod+k s", "a plain second step within a second"));
		await open.user.keyboard("{Enter}");
		await waitFor(() => assert.deepEqual(written(open), [{ [Save.id]: { add: ["mod+k s"] } }]));
		await waitFor(() => assert.ok(rowOf(Save.id).includes("Ctrl+K SYours"), rowOf(Save.id)));
	});

	it("shows each key's value, folds the keys past three, and adds a key with its value picked", async () => {
		const open = await opened();
		await listsCommands();
		assert.equal(rowOf(Slot.id), "Go to slotCtrl+1→ 1Ctrl+2→ 2Ctrl+3→ 3Show all 5 keys");
		await open.user.click(open.screen.getByRole("button", { name: "Show all 5 keys", expanded: false }));
		await waitFor(() => assert.ok(rowOf(Slot.id).endsWith("Ctrl+5→ 5Show fewer keys"), rowOf(Slot.id)));
		assert.ok(open.screen.getByRole("button", { name: "Show fewer keys", expanded: true }));
		await open.user.click(found(`[data-key-add="${Slot.id}"]`));
		await open.user.type(found("[data-key-input]"), "ctrl+alt+9");
		assert.ok(found("[data-key-args]").textContent?.includes("1"), "the first value offered");
		await open.user.click(found("[data-key-args]"));
		await open.user.click(await waitFor(() => found('[data-pick-option="3"]')));
		await open.user.click(found("[data-key-save]"));
		await waitFor(() => assert.deepEqual(written(open), [{ [Slot.id]: { add: [{ key: "ctrl+alt+9", args: 4 }] } }]));
		await waitFor(() => assert.ok(rowOf(Slot.id).includes("Ctrl+Alt+9→ 4 · Yours"), rowOf(Slot.id)));
	});

	it("adds a key with args over a default of the same key, which goes, and offers none where the args may be left out", async () => {
		const open = await opened();
		await listsCommands();
		await open.user.click(found(`[data-key-add="${Slot.id}"]`));
		await open.user.type(found("[data-key-input]"), "mod+2");
		await open.user.click(found("[data-key-args]"));
		await waitFor(() => found('[data-pick-option=""]'));
		await open.user.click(found('[data-pick-option="4"]'));
		await open.user.click(found("[data-key-save]"));
		await waitFor(() =>
			assert.deepEqual(written(open), [{ [Slot.id]: { add: [{ key: "mod+2", args: 5 }], remove: ["mod+2"] } }]),
		);
	});

	it("cancels on Escape, and adds Escape itself typed by name", async () => {
		const open = await opened();
		await listsCommands();
		await open.user.click(found(`[data-key-add="${Save.id}"]`));
		await open.user.keyboard("{Control>}y{/Control}{Escape}");
		await waitFor(() => assert.ok(document.querySelector("[data-key-input]") === null, "cancelled"));
		assert.ok(document.querySelector("[data-keys-editor]") !== null, "the editor still open");
		await open.user.click(found(`[data-key-add="${Save.id}"]`));
		await open.user.type(found("[data-key-input]"), "escape");
		await open.user.click(found("[data-key-save]"));
		await waitFor(() => assert.deepEqual(written(open), [{ [Save.id]: { add: ["escape"] } }]));
	});

	it("takes out the person's own key, removes a default and one from this Pi, restores and resets", async () => {
		const open = await opened({ [NewTerminal.id]: { add: ["mod+t"] } });
		await listsCommands();
		await open.user.click(
			await waitFor(() => found(`[data-key-command="${NewTerminal.id}"] [data-key-remove="mod+t"]`)),
		);
		await waitFor(() => assert.deepEqual(written(open).at(-1), {}));
		await open.user.click(
			await waitFor(() => found(`[data-key-command="${NewTerminal.id}"] [data-key-remove="mod+shift+t"]`)),
		);
		await waitFor(() => assert.deepEqual(written(open).at(-1), { [NewTerminal.id]: { remove: ["mod+shift+t"] } }));
		await waitFor(() => assert.ok(rowOf(NewTerminal.id).includes("Removed: Ctrl+Shift+T")));
		await open.user.click(open.screen.getByRole("button", { name: "Restore Ctrl+Shift+T" }));
		await waitFor(() => assert.deepEqual(written(open).at(-1), {}));
		await open.user.click(await waitFor(() => found(`[data-key-command="${Find.id}"] [data-key-remove="mod+f"]`)));
		await waitFor(() => assert.deepEqual(written(open).at(-1), { [Find.id]: { remove: ["mod+f"] } }));
		await open.user.click(await open.screen.findByRole("button", { name: "Reset shortcuts for Find" }));
		await waitFor(() => assert.deepEqual(written(open).at(-1), {}));
	});

	it("keeps both of two quick changes: the second waits for the first and builds on it", async () => {
		const open = await opened();
		await listsCommands();
		// The first write's frame held: the second change is asked while it is out.
		open.frames.gate("remove");
		await open.user.click(
			await waitFor(() => found(`[data-key-command="${NewTerminal.id}"] [data-key-remove="mod+shift+t"]`)),
		);
		await waitFor(() => assert.ok(open.frames.held().length > 0, "the first write out"));
		await open.user.click(found(`[data-key-command="${Find.id}"] [data-key-remove="mod+f"]`));
		open.frames.release();
		await waitFor(() =>
			assert.deepEqual(written(open).at(-1), {
				[NewTerminal.id]: { remove: ["mod+shift+t"] },
				[Find.id]: { remove: ["mod+f"] },
			}),
		);
		assert.equal(written(open).length, 2, "two writes, in order");
	});

	it("says a file that can't be read, and shows only the latest file picked", async () => {
		const open = await opened();
		await listsCommands();
		await open.user.upload(found("[data-keys-file]") as HTMLInputElement, new Unreadable([""], "broken.json"));
		await waitFor(() =>
			assert.equal(
				found("[data-keys-editor] [data-keys-file] + [data-error-line]").textContent,
				"That isn't a list of keys: unreadable",
			),
		);
		const slow = new Slow(['{ "acme.tools.find": { "remove": ["mod+f"] } }'], "slow.json");
		await open.user.upload(found("[data-keys-file]") as HTMLInputElement, slow);
		const quick = new File(['{ "acme.tools.save": { "add": ["mod+s"] } }'], "quick.json");
		await open.user.upload(found("[data-keys-file]") as HTMLInputElement, quick);
		await waitFor(() => found("[data-keys-import-sheet]"));
		slow.finish();
		await waitFor(() =>
			assert.deepEqual(
				Array.from(document.querySelectorAll("[data-keys-import-change]"), (row) => row.textContent),
				["Save alladds Ctrl+S"],
			),
		);
	});

	it("shows a change of a key's args alone in the import's preview", async () => {
		const open = await opened({ [Save.id]: { add: [{ key: "mod+s", args: { all: true } }] } });
		await listsCommands();
		const file = new File(
			['{ "acme.tools.save": { "add": [{ "key": "mod+s", "args": { "all": false } }] } }'],
			"keys.json",
		);
		await open.user.upload(found("[data-keys-file]") as HTMLInputElement, file);
		await waitFor(() =>
			assert.deepEqual(
				Array.from(document.querySelectorAll("[data-keys-import-change]"), (row) => row.textContent),
				['Save alladds Ctrl+S (→ {"all":false})'],
			),
		);
	});

	it("checks the JSON before it saves, and imports after saying what changes", async () => {
		const open = await opened({ [NewTerminal.id]: { add: ["mod+t"] } });
		await listsCommands();
		await tool(open, "[data-keys-json]");
		const text = (await waitFor(() => found("[data-keys-json-text]"))) as HTMLTextAreaElement;
		assert.ok(text.value.includes('"mod+t"'), text.value);
		fireEvent.change(text, { target: { value: '{ "acme.tools.save": { "add": ["mod+nope"] } }' } });
		await open.user.click(found("[data-keys-json-save]"));
		await waitFor(() => assert.ok(document.querySelector("[data-keys-json-sheet] [data-error-line]") !== null));
		assert.deepEqual(written(open), [], "nothing saved");
		fireEvent.change(text, { target: { value: '{ "acme.tools.save": { "add": ["mod+s"] } }' } });
		await open.user.click(found("[data-keys-json-save]"));
		await waitFor(() => assert.deepEqual(written(open), [{ [Save.id]: { add: ["mod+s"] } }]));
		await waitFor(() => assert.ok(document.querySelector("[data-keys-json-sheet]") === null, "closed once saved"));
		const file = new File(['{ "acme.tools.find": { "remove": ["mod+f"] } }'], "keys.json", {
			type: "application/json",
		});
		await open.user.upload(found("[data-keys-file]") as HTMLInputElement, file);
		await waitFor(() =>
			assert.deepEqual(
				Array.from(document.querySelectorAll("[data-keys-import-change]"), (row) => row.textContent),
				["Findremoves Ctrl+F", "Save allback to its defaults"],
			),
		);
		assert.equal(written(open).length, 1, "nothing replaced before Replace");
		await open.user.click(found("[data-keys-import-replace]"));
		await waitFor(() => assert.deepEqual(written(open).at(-1), { [Find.id]: { remove: ["mod+f"] } }));
	});

	it("shows one command alone, Show all asking for every one", async () => {
		const open = await opened({}, DESKTOP, [], Save.id);
		await waitFor(() => assert.deepEqual(listed(), [Save.id]));
		assert.equal(found("[data-keys-only]").textContent, "Showing Save allShow all commands");
		assert.ok(document.querySelector("[data-keys-search]") === null, "no search while one shows");
		await open.user.click(found("[data-keys-show-all]"));
		assert.deepEqual(showAll, ["all"]);
	});

	it("is rows on a phone, a tap opening the command's sheet with its keys", async () => {
		const open = await opened({}, PHONE);
		await listsCommands();
		await open.user.click(found(`[data-keys-list] [data-key-open="${NewTerminal.id}"]`));
		const sheet = await waitFor(() => found(`[data-key-sheet="${NewTerminal.id}"]`));
		assert.ok(sheet.querySelector('[data-key="mod+shift+t"]') !== null, "its keys in the sheet");
		await open.user.click(found("[data-key-remove]", sheet));
		await waitFor(() => assert.deepEqual(written(open).at(-1), { [NewTerminal.id]: { remove: ["mod+shift+t"] } }));
	});
});
