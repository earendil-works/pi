// The keys editor (`keys-editor.tsx`, `command-list.tsx`, `command-keys.tsx`, `key-recorder.tsx`, `keys-json.tsx`,
// `keys-preference.tsx`, `keys-editor-hold.tsx`) on page stand-ins, off a Mac (Ctrl), a test plugin's commands declared
// and the Pi's file's change contributed as `KeyRules` would: the row of the person's settings sums the person's entries
// up and opens the editor in its sheet, Back closing it; every command is listed with its plugin's title, its keys and where each comes
// from (Default, From this Pi, Yours), a key also on another command says so, and a person's entry for a command no
// plugin declares has a row of its own; an owner is told how the Pi's file stands (broken, entries skipped); the search reads titles, or a key pressed; + records a key (two steps within a
// second) while the dispatcher runs nothing, Escape cancels and a key typed by name is added; × on yours takes it out of
// `add`, × on a default or the Pi's puts it in `remove`, Restore and Reset undo; Edit as JSON checks before it saves;
// Import shows what changes before Replace; the menu's "Change keys…" opens the editor on one command; on a phone a
// tap opens a command's sheet.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	allow,
	constant,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	type FacetSelf,
	plugin,
	Translations,
} from "@earendil-works/p4/v1";
import { MyPreferences } from "@earendil-works/p4/v1/preferences";
import { DESKTOP, ids, PHONE, type Viewport } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, pageStandIns, type StandIn } from "@earendil-works/p4/v1/testing/page";
import { type Command, command, pluginTitle, ShapesIcon, useCommand, useHost } from "@earendil-works/p4/v1/web";
import { KeyRules } from "@earendil-works/p4/v1/web/kit";
import { fireEvent, waitFor } from "@testing-library/dom";
import { useState } from "react";
import { KeysEditorHold, openKeysEditor } from "../keys-editor-hold.tsx";
import { KeysPreference } from "../keys-preference.tsx";
import { type FileStatus, Keys, PiKeysFile, type StoredChanges } from "../own.ts";

/** The test plugin's maker and its texts. */
const tools = plugin("acme.tools");
const toolMessages = tools.messages({
	en: { plugin: "Acme tools", terminal: "New terminal", clear: "Clear screen", find: "Find", save: "Save all" },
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

/** What New terminal's handler ran. */
const ran: string[] = [];

/** The test plugin: its commands, its title, and the Pi's file giving Find Ctrl+F. */
const toolsWeb = defineFacet((_host, self: FacetSelf) => {
	for (const each of [NewTerminal, Clear, Find, Save]) command(self, each);
	pluginTitle(self, { plugin: tools.name, title: toolMessages.message("plugin"), icon: ShapesIcon });
	self.contribute(KeyRules, { pi: new Map([[Find.id, { add: ["mod+f"] }]]), person: new Map() });
	self.contribute(Translations, toolMessages.translations);
});

/** New terminal's handler, page-wide: a press of its key outside the editor's field runs it. */
function Handler() {
	useCommand(NewTerminal, () => void ran.push(NewTerminal.id));
	return null;
}

/**
 * The editor as the person's settings and the menu open it: the row (titled as its registration), the hold that draws
 * the sheet, a button standing in for the menu.
 */
function Page() {
	const host = useHost();
	const [focus] = useState(() => <button data-outside="" type="button" />);
	return (
		<>
			{focus}
			<Handler />
			<KeysPreference description={undefined} label="Keyboard shortcuts" />
			<KeysEditorHold />
			<button data-change-keys="" onClick={() => openKeysEditor(host, Save.id)} type="button" />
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

beforeEach(() => {
	// Off a Mac: `mod` is Ctrl, as the dispatcher and the editor read it.
	Object.defineProperty(navigator, "platform", { value: "Win32", configurable: true });
});

afterEach(async () => {
	const done = page;
	page = undefined;
	ran.length = 0;
	if (done === undefined) return;
	try {
		assert.deepEqual(done.errors, []);
	} finally {
		await done.close(context);
	}
});

/** The Pi's file as its owners see it: at `path`, standing as `status`. */
function piFile(status: FileStatus): StandIn {
	return {
		serve: (host) =>
			host.serve(PiKeysFile, () => ({ path: constant("/pi/keybindings.json"), status: constant(status) }), {
				admit: () => constant(allow({})),
			}),
	};
}

async function opened(
	entries: StoredChanges = {},
	viewport: Viewport = DESKTOP,
	serve: readonly StandIn[] = [],
): Promise<PageStandIns> {
	page = await pageStandIns(
		{
			serve,
			as: { person: ids.person("anna"), name: "Anna", owner: true },
			builtIns: ["things", "preferences"],
			facets: [{ name: "acme-tools", facet: toolsWeb }],
			preferences: [[Keys, entries]],
			viewport,
		},
		context,
	);
	page.render(<Page />);
	return page;
}

/** Opens the editor from its row. */
async function openEditor(open: PageStandIns): Promise<void> {
	await open.user.click(await waitFor(() => found("[data-keys-open]")));
	await waitFor(() => found(`[data-keys-editor] [data-key-command="${Save.id}"]`));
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
	it("is one row summing up the entries, opening the editor in its sheet; Back closes it", async () => {
		const open = await opened({ [NewTerminal.id]: { add: ["mod+t"] }, "acme.gone.cmd": { add: ["mod+g"] } });
		await waitFor(() =>
			assert.equal(found("[data-keys-open]").textContent, "Keyboard shortcuts2 commands changed by you"),
		);
		await openEditor(open);
		assert.ok(document.querySelector("[data-sheet-frame] [data-keys-editor]") !== null, "in its sheet");
		open.back();
		await waitFor(() => assert.ok(document.querySelector("[data-keys-editor]") === null, "closed by Back"));
	});

	it("lists every command with its plugin, its keys and where each comes from", async () => {
		const open = await opened({ [NewTerminal.id]: { add: ["mod+t"] }, "acme.gone.cmd": { add: ["mod+g"] } });
		await openEditor(open);
		await waitFor(() => assert.ok(rowOf(NewTerminal.id).includes("Ctrl+TYours")));
		assert.equal(
			rowOf(NewTerminal.id),
			"New terminalAcme toolsCtrl+TYoursCtrl+Shift+TDefaultAlso on: Clear screenReset",
			"the person's key first, the default after; the shared key says where else",
		);
		assert.ok(rowOf(Find.id).startsWith("FindAcme toolsCtrl+FFrom this Pi"), rowOf(Find.id));
		assert.ok(rowOf(Save.id).startsWith("Save allAcme toolsNo key"), rowOf(Save.id));
		assert.ok(rowOf("acme.gone.cmd").startsWith("acme.gone.cmdNo plugin declares this command"));
		assert.equal(listed().at(-1), "acme.gone.cmd", "an unknown command's entry last");
	});

	it("tells an owner how the Pi's file stands: broken, or entries skipped", async () => {
		const open = await opened({}, DESKTOP, [piFile({ kind: "broken", error: "not JSON", lastGood: true })]);
		await openEditor(open);
		await waitFor(() =>
			assert.equal(
				found("[data-keys-editor] [data-error-line]").textContent,
				"This Pi's /pi/keybindings.json can't be read: not JSON. Its last good content is in effect.",
			),
		);
	});

	it("tells an owner the Pi's file's entries it skips", async () => {
		const open = await opened({}, DESKTOP, [piFile({ kind: "read", skipped: { [Save.id]: "no key" } })]);
		await openEditor(open);
		await waitFor(() =>
			assert.equal(
				found("[data-keys-editor] [data-error-line]").textContent,
				"/pi/keybindings.json skips Save all: no key",
			),
		);
	});

	it("searches by title, and by a key pressed", async () => {
		const open = await opened();
		await openEditor(open);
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
		await openEditor(open);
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
		await waitFor(() => assert.ok(rowOf(Save.id).includes("Ctrl+KSYours"), rowOf(Save.id)));
	});

	it("cancels on Escape, and adds Escape itself typed by name", async () => {
		const open = await opened();
		await openEditor(open);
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
		await openEditor(open);
		await open.user.click(
			await waitFor(() => found(`[data-key-command="${NewTerminal.id}"] [data-key-remove="mod+t"]`)),
		);
		await waitFor(() => assert.deepEqual(written(open).at(-1), {}));
		await open.user.click(
			await waitFor(() => found(`[data-key-command="${NewTerminal.id}"] [data-key-remove="mod+shift+t"]`)),
		);
		await waitFor(() => assert.deepEqual(written(open).at(-1), { [NewTerminal.id]: { remove: ["mod+shift+t"] } }));
		await waitFor(() => assert.ok(rowOf(NewTerminal.id).includes("Removed: Ctrl+Shift+T")));
		await open.user.click(found(`[data-key-command="${NewTerminal.id}"] [data-key-restore="mod+shift+t"]`));
		await waitFor(() => assert.deepEqual(written(open).at(-1), {}));
		await open.user.click(await waitFor(() => found(`[data-key-command="${Find.id}"] [data-key-remove="mod+f"]`)));
		await waitFor(() => assert.deepEqual(written(open).at(-1), { [Find.id]: { remove: ["mod+f"] } }));
		await open.user.click(await waitFor(() => found(`[data-key-reset="${Find.id}"]`)));
		await waitFor(() => assert.deepEqual(written(open).at(-1), {}));
	});

	it("keeps both of two quick changes: the second waits for the first and builds on it", async () => {
		const open = await opened();
		await openEditor(open);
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
		await openEditor(open);
		await open.user.upload(found("[data-keys-file]") as HTMLInputElement, new Unreadable([""], "broken.json"));
		await waitFor(() =>
			assert.equal(
				found("[data-keys-tools] + [data-error-line]").textContent,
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

	it("shows a change of a key's args or flag alone in the import's preview", async () => {
		const open = await opened({ [Save.id]: { add: [{ key: "mod+s", args: { all: true } }] } });
		await openEditor(open);
		const file = new File(
			['{ "acme.tools.save": { "add": [{ "key": "mod+s", "args": { "all": false }, "inKeptViews": true }] } }'],
			"keys.json",
		);
		await open.user.upload(found("[data-keys-file]") as HTMLInputElement, file);
		await waitFor(() =>
			assert.deepEqual(
				Array.from(document.querySelectorAll("[data-keys-import-change]"), (row) => row.textContent),
				['Save alladds Ctrl+S (in kept views, args {"all":false})'],
			),
		);
	});

	it("checks the JSON before it saves, and imports after saying what changes", async () => {
		const open = await opened({ [NewTerminal.id]: { add: ["mod+t"] } });
		await openEditor(open);
		await open.user.click(found("[data-keys-json]"));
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

	it("opens on one command for the menu's Change keys…, Show all showing every one", async () => {
		const open = await opened();
		await open.user.click(await waitFor(() => found("[data-change-keys]")));
		await waitFor(() => assert.deepEqual(listed(), [Save.id]));
		await open.user.click(found("[data-keys-show-all]"));
		await waitFor(() => assert.ok(listed().length >= 4, listed().join()));
	});

	it("is rows on a phone, a tap opening the command's sheet with its keys", async () => {
		const open = await opened({}, PHONE);
		await openEditor(open);
		await open.user.click(found(`[data-keys-list] [data-key-open="${NewTerminal.id}"]`));
		const sheet = await waitFor(() => found(`[data-key-sheet="${NewTerminal.id}"]`));
		assert.ok(sheet.querySelector('[data-key="mod+shift+t"]') !== null, "its keys in the sheet");
		await open.user.click(found("[data-key-remove]", sheet));
		await waitFor(() => assert.deepEqual(written(open).at(-1), { [NewTerminal.id]: { remove: ["mod+shift+t"] } }));
	});
});
