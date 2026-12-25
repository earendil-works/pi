// The keys editor (`keys-editor.tsx`, `command-list.tsx`, `command-keys.tsx`, `key-recorder.tsx`, `keys-json.tsx`,
// `editor-rows.ts`) in a page of its own, off a Mac (Ctrl), a test plugin's commands declared, the Pi's and the device
// policy's `keybindings.json` written where a case shows them: what the person changed is summed up above the commands (nothing when nothing is);
// every command is listed under its plugin's title, by title, with its keys, their args and where each comes from
// unless a default (From this Pi, Yours), the keys past three folded, a key also on another command says so, and a person's entry for a command no plugin declares has a
// row of its own in a group last; an owner is told how the Pi's file stands (broken, entries skipped); the search
// reads titles, or a key pressed; + records a key (two steps within a second) while the dispatcher runs nothing, with
// its args picked from the defaults' (one over a default of the same key replacing it),
// Escape cancels and a key typed by name is added; × on yours takes it out of `add`, × on a default or the Pi's puts it
// in `remove`, Restore and Reset undo; the tools' menu's Edit as JSON checks before it saves; Import shows what changes
// before Replace; for one command alone it shows that one, Show all asking for every one; on a phone a tap opens a
// command's sheet. Its section in the person's settings, and the menu's "Change keys…": `keys-section.test.tsx`.
// roam-test: plugins test/plugins/keys-tools

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { MyPreferences } from "@earendil-works/pi-roam/v1/preferences";
import { DESKTOP, PHONE, type Viewport } from "@earendil-works/pi-roam/v1/testing";
import { type ComponentPage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { useCommand } from "@earendil-works/pi-roam/v1/web";
import { fireEvent, waitFor } from "@testing-library/dom";
import { useState } from "react";
import { devicePolicy } from "../../../test/component-world.node.ts";
import { piKeys, piKeysUnreadable } from "../../../test/pi-keys.node.ts";
import { onPlatform } from "../../../test/platform.ts";
import keysTools, { Clear, Find, NewTerminal, Save, Slot } from "../../../test/plugins/keys-tools/web.tsx";
import { present } from "../../../test/world-page.tsx";
import { KeysEditor } from "../keys-editor.tsx";
import { Keys, type StoredChanges } from "../own.ts";

/** What New terminal's handler ran. */
const ran: string[] = [];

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

/** The calls the case's own seeding made, before what the editor writes. */
let seeded = 0;

/** Anna's page, the owner's, with the person's changes `entries` stored: every command's keys, or `only`'s alone. */
async function opened(
	entries: StoredChanges = {},
	{ viewport = DESKTOP, only }: { readonly viewport?: Viewport; readonly only?: string } = {},
): Promise<ComponentPage> {
	const page = await componentPage({
		as: "owner",
		builtIns: ["things", "preferences", "commands"],
		facets: [{ name: "keys-tools", facet: keysTools }],
		viewport,
	});
	if (Object.keys(entries).length > 0) {
		await (await page.host.get(MyPreferences, { key: Keys.name }, context)).set(
			{ version: 1, value: entries },
			context,
		);
	}
	seeded = page.calls.log.length;
	page.render(<Page only={only} />);
	return page;
}

/** The Pi's file gives Find Ctrl+F, the device policy's Save all Ctrl+S; answers the Pi's path. Both read. */
async function files(): Promise<string> {
	await devicePolicy("keybindings.json", { [Save.id]: { add: ["mod+s"] } });
	const path = await piKeys(JSON.stringify({ [Find.id]: { add: ["mod+f"] } }));
	await waitFor(() => assert.ok(rowOf(Find.id).includes("From this Pi"), rowOf(Find.id)));
	await waitFor(() => assert.ok(rowOf(Save.id).includes("From device policy"), rowOf(Save.id)));
	return path;
}

/** Waits until the editor lists its commands. */
async function listsCommands(): Promise<void> {
	await waitFor(() => found(`[data-keys-editor] [data-key-command="${Save.id}"]`));
}

/** Opens the tools' menu and picks the item `selector` names, once the menu is open. */
async function tool(open: ComponentPage, selector: string): Promise<void> {
	await open.user.click(found("[data-keys-tools]"));
	await open.user.click(await waitFor(() => found(`[data-keys-tools-popup] ${selector}`)));
}

/** Picks `file` for the import, as the browser's file chooser does. */
function pickFile(file: File): void {
	const picked = new DataTransfer();
	picked.items.add(file);
	const input = found("[data-keys-file]") as HTMLInputElement;
	input.files = picked.files;
	fireEvent.change(input);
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
function written(open: ComponentPage): readonly unknown[] {
	return open.calls.log
		.slice(seeded)
		.filter((call) => call.contract === MyPreferences.name && call.method === "set")
		.map((call) => (call.args[0] as { readonly value: unknown }).value);
}

/**
 * The editor says `summary` of the person's changes (`null`: none): the last write is saved. A case that ends while one
 * is still out cancels it, which the server reports.
 */
function summed(summary: string | null): Promise<void> {
	return waitFor(() => assert.equal(document.querySelector("[data-keys-summary]")?.textContent ?? null, summary));
}

describe("the keys editor", () => {
	onPlatform("Win32");

	it("sums up the person's changes above the commands, and says nothing when nothing changed", async () => {
		const open = await opened({ [NewTerminal.id]: { add: ["mod+t"] }, "acme.gone.cmd": { add: ["mod+g"] } });
		await waitFor(() => assert.equal(found("[data-keys-summary]").textContent, "2 commands changed by you"));
		// Each put back: nothing changed any more.
		await open.user.click(await present(`[data-key-reset="${NewTerminal.id}"]`));
		await open.user.click(await present('[data-key-reset="acme.gone.cmd"]'));
		await waitFor(() => assert.deepEqual(written(open).at(-1), {}));
		await open.loaded();
		found(`[data-key-command="${Save.id}"]`);
		assert.ok(document.querySelector("[data-keys-summary]") === null, "nothing changed, nothing said");
	});

	it("lists every command under its plugin's title, by title, with its keys and where each comes from", async () => {
		await opened({ [NewTerminal.id]: { add: ["mod+t"] }, "acme.gone.cmd": { add: ["mod+g"] } });
		await listsCommands();
		await files();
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
		assert.deepEqual(groups().at(-1), ["Not declared by any plugin", ["acme.gone.cmd"]], "an unknown entry last");
	});

	it("tells an owner a file that can't be read, and whether its last good keys apply", async () => {
		await opened();
		await listsCommands();
		const path = await files();
		await piKeysUnreadable();
		await waitFor(() =>
			assert.equal(
				found("[data-keys-editor] [data-error-line]").textContent,
				`${path} can't be read: not a regular file. Its last good keys are in effect.`,
			),
		);
		assert.ok(rowOf(Find.id).includes("From this Pi"), "they are");
	});

	// Astra, code review: a bad edit after a good file (kept, nothing skipped) showed nothing at all.
	it("tells an owner a file whose newest edit can't be used, its last good keys in effect", async () => {
		await opened();
		await listsCommands();
		const path = await files();
		await piKeys("[]");
		await waitFor(() =>
			assert.equal(
				found("[data-keys-editor] [data-error-line]").textContent,
				`${path} has an edit that can't be used; its last good keys are in effect.`,
			),
		);
		assert.ok(rowOf(Find.id).includes("From this Pi"), "they are");
	});

	it("tells an owner the entries a file skips, the device policy's too", async () => {
		await opened();
		await listsCommands();
		await files();
		const path = await piKeys(JSON.stringify({ [Save.id]: { add: ["mod+nope"] } }));
		await waitFor(() =>
			assert.equal(
				found("[data-keys-editor] [data-error-line]").textContent,
				`${path} skips Save all: add, key 1: not a key`,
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
				.filter((id) => id.startsWith("roam-test-keys-tools."))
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
		await summed("1 command changed by you");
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
		await summed("1 command changed by you");
	});

	it("takes out the person's own key, removes a default and one from this Pi, restores and resets", async () => {
		// Each change drawn as stored before the next press: a row that grows or shrinks moves those below it.
		const open = await opened({ [NewTerminal.id]: { add: ["mod+t"] } });
		await listsCommands();
		await files();
		await open.user.click(
			await waitFor(() => found(`[data-key-command="${NewTerminal.id}"] [data-key-remove="mod+t"]`)),
		);
		await waitFor(() => assert.deepEqual(written(open).at(-1), {}));
		await open.loaded();
		await open.user.click(
			await waitFor(() => found(`[data-key-command="${NewTerminal.id}"] [data-key-remove="mod+shift+t"]`)),
		);
		await waitFor(() => assert.deepEqual(written(open).at(-1), { [NewTerminal.id]: { remove: ["mod+shift+t"] } }));
		await waitFor(() => assert.ok(rowOf(NewTerminal.id).includes("Removed: Ctrl+Shift+T")));
		await open.loaded();
		await open.user.click(open.screen.getByRole("button", { name: "Restore Ctrl+Shift+T" }));
		await waitFor(() => assert.deepEqual(written(open).at(-1), {}));
		await open.loaded();
		await open.user.click(await waitFor(() => found(`[data-key-command="${Find.id}"] [data-key-remove="mod+f"]`)));
		await waitFor(() => assert.deepEqual(written(open).at(-1), { [Find.id]: { remove: ["mod+f"] } }));
		await open.loaded();
		await open.user.click(await open.screen.findByRole("button", { name: "Reset shortcuts for Find" }));
		await waitFor(() => assert.deepEqual(written(open).at(-1), {}));
		await summed(null);
	});

	it("keeps both of two quick changes: the second waits for the first and builds on it", async () => {
		const open = await opened();
		await listsCommands();
		await files();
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
		await summed("2 commands changed by you");
	});

	it("says a file that can't be read, and shows only the latest file picked", async () => {
		await opened();
		await listsCommands();
		pickFile(new Unreadable([""], "broken.json"));
		await waitFor(() =>
			assert.equal(
				found("[data-keys-editor] [data-keys-file] + [data-error-line]").textContent,
				"That isn't a list of keys: unreadable",
			),
		);
		const slow = new Slow([`{ "${Find.id}": { "remove": ["mod+f"] } }`], "slow.json");
		pickFile(slow);
		const quick = new File([`{ "${Save.id}": { "add": ["mod+s"] } }`], "quick.json");
		pickFile(quick);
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
		await opened({ [Save.id]: { add: [{ key: "mod+s", args: { all: true } }] } });
		await listsCommands();
		const file = new File(
			[`{ "${Save.id}": { "add": [{ "key": "mod+s", "args": { "all": false } }] } }`],
			"keys.json",
		);
		pickFile(file);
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
		fireEvent.change(text, { target: { value: `{ "${Save.id}": { "add": ["mod+nope"] } }` } });
		await open.user.click(found("[data-keys-json-save]"));
		await waitFor(() => assert.ok(document.querySelector("[data-keys-json-sheet] [data-error-line]") !== null));
		assert.deepEqual(written(open), [], "nothing saved");
		fireEvent.change(text, { target: { value: `{ "${Save.id}": { "add": ["mod+s"] } }` } });
		await open.user.click(found("[data-keys-json-save]"));
		await waitFor(() => assert.deepEqual(written(open), [{ [Save.id]: { add: ["mod+s"] } }]));
		await waitFor(() => assert.ok(document.querySelector("[data-keys-json-sheet]") === null, "closed once saved"));
		const file = new File([`{ "${Find.id}": { "remove": ["mod+f"] } }`], "keys.json", {
			type: "application/json",
		});
		pickFile(file);
		await waitFor(() =>
			assert.deepEqual(
				Array.from(document.querySelectorAll("[data-keys-import-change]"), (row) => row.textContent),
				["Findremoves Ctrl+F", "Save allback to its defaults"],
			),
		);
		assert.equal(written(open).length, 1, "nothing replaced before Replace");
		await open.user.click(found("[data-keys-import-replace]"));
		await waitFor(() => assert.deepEqual(written(open).at(-1), { [Find.id]: { remove: ["mod+f"] } }));
		await waitFor(() => assert.ok(document.querySelector("[data-keys-import-sheet]") === null, "closed once saved"));
	});

	it("shows one command alone, Show all asking for every one", async () => {
		const open = await opened({}, { only: Save.id });
		await waitFor(() => assert.deepEqual(listed(), [Save.id]));
		assert.equal(found("[data-keys-only]").textContent, "Showing Save allShow all commands");
		assert.ok(document.querySelector("[data-keys-search]") === null, "no search while one shows");
		await open.user.click(found("[data-keys-show-all]"));
		assert.deepEqual(showAll, ["all"]);
	});

	it("is rows on a phone, a tap opening the command's sheet with its keys", async () => {
		const open = await opened({}, { viewport: PHONE });
		await listsCommands();
		await open.user.click(found(`[data-keys-list] [data-key-open="${NewTerminal.id}"]`));
		const sheet = await waitFor(() => found(`[data-key-sheet="${NewTerminal.id}"]`));
		assert.ok(sheet.querySelector('[data-key="mod+shift+t"]') !== null, "its keys in the sheet");
		await open.user.click(found("[data-key-remove]", sheet));
		await waitFor(() => assert.deepEqual(written(open).at(-1), { [NewTerminal.id]: { remove: ["mod+shift+t"] } }));
		await summed("1 command changed by you");
	});
});
