// The owner's Plugins app's list (`plugins-page.tsx`, `plugin-switch.tsx`, `plugins-route.ts`) in a page of its own on the
// real server, over a plugin root of the case's (`plugins-root.ts`), drawn at its address as the page root draws it. Its
// addresses: each row of the route table parsed and formatted. A plugin is named by its manifest's title, in German
// through `PluginTexts`, a folder without a manifest by its name in words; a refused folder says it still runs and why it
// is refused, a shadowed one what shadows it; two folders of one Chord name in two roots are two rows; Apply shows the
// server's count of what it would take (`toApply`). What changed: each change an Apply would take, read on demand and
// again as it changes. Switches: the rows grouped by where they come from (Earendil, Yours, an installed one's among
// Yours), a free switch turning at once while its call is out ("Turning off…"), a required row without a switch (a link
// to its view), a locked one disabled with what locks it, a switch's ⋯ opening its view; a switch others need asks once
// (checked: them too, unchecked: the plugin alone, `others: "leave"`), Back closing the question; a refusal's words in the
// row's line. A plugin's page errors: counted on its row's line (its state loaded), listed on its view, the newest first.
// A plugin's view: `plugin-view.component.test.tsx`; what a restart is needed for: `plugins-page-restart.test.tsx`; more
// plugins than a window: `plugins-page-windows.test.tsx`.
// roam-test: server plugins/chrome/test/plugins-root.ts

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ControlPlugins } from "@earendil-works/pi-roam/v1/control";
import { DESKTOP, ids, PHONE } from "@earendil-works/pi-roam/v1/testing";
import type { ComponentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { navigate } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { back, gone, here, present } from "../../../test/world-page.tsx";
import { type PluginsRoute, pluginsPath, pluginsRoute } from "../plugins-route.ts";
import { callsOf, folderOf, LIST, pluginNamed, pluginsApp, viewAt } from "./plugins-app.tsx";
import {
	applied,
	dependencyUpdated,
	installedRepository,
	nativeSource,
	nothingToApply,
	ownCopy,
	pageErrors,
	pagesKeep,
	pagesTake,
	pairSource,
	repository,
	rootFileMoved,
	rootFiles,
	sourceAdded,
	unbuiltRepository,
} from "./plugins-case.node.ts";
import { manifest } from "./plugins-root-files.ts";
import { piJson } from "./policy-page.component.node.ts";

/** Plugin `folder`'s switch (its row carries the switch's hooks), or its row's link where it has none, once drawn. */
const hookOf = (folder: string) => present(`[data-chrome-plugin="${folder}"]`);

/** Plugin `folder`'s whole row: its title, its line, its switch and its ⋯. */
const rowOf = async (folder: string) => (await hookOf(folder)).closest("li")!;

/** Waits until `folder`'s row says `words`. */
const rowSays = (folder: string, words: string) =>
	waitFor(async () => {
		const said = (await rowOf(folder)).textContent ?? "";
		assert.ok(said.includes(words), `${folder} says ${words}: ${said}`);
	});

/** Opens `folder`'s view from its row: its ⋯, where the row's press turns its switch. */
const openView = async (page: ComponentPage, folder: string) =>
	page.user.click((await rowOf(folder)).querySelector("a")!);

/** A server facet that builds, and is not what `plugins-root.ts` wrote. */
const EDITED = 'import { defineFacet } from "@earendil-works/pi-roam/v1";\nexport default defineFacet(() => void 0);\n';

/** The words of the page's status. */
const statusSays = (words: string) =>
	waitFor(() => assert.equal(document.querySelector("[data-chrome-plugins-status]")?.textContent, words));

/** The text of Apply, if offered. */
const applyOffered = () => document.querySelector("[data-chrome-plugins-apply]")?.textContent;

describe("the owner's Plugins page", () => {
	it("names a plugin by its manifest's title, in the reader's language where a translation gives one", async () => {
		const page = await pluginsApp();
		await rowSays("polls", "Polls");
		// A folder with no manifest that can be read: its name in words.
		await rowSays("broken", "Broken");
		page.setLanguage("de");
		await rowSays("polls", "Umfragen");
		await rowSays("tally", "Tally");
	});

	it("names a folder without a page title by its manifest, says a refused one still runs and why, and what shadows one", async () => {
		// Polls takes a name that is Pi Roam's own (and has German texts), and Tally gets a copy in the Pi's own root, which comes first.
		await ownCopy("tally");
		await applied();
		await rootFiles({
			"polls/plugin.json": JSON.stringify({
				name: "pi.files",
				version: "1.0.0",
				title: "My copy",
				description: "x",
			}),
		});
		const page = await pluginsApp();
		await hookOf("broken");
		// Pi reads the folders again with a check of any of them.
		await page.user.click(await hookOf("broken"));
		await page.user.click(await present("[data-chrome-plugin-check-again]"));
		await back();
		await present('[data-chrome-plugin="polls"][data-chrome-plugin-state="refused_running"]');
		// Titled by its own manifest while its old code runs, never by what runs nor by the name it can't have.
		await rowSays("polls", "My copy");
		await rowSays("polls", "refused · still running");
		page.setLanguage("de");
		await rowSays("commands", "Befehle");
		await rowSays("polls", "My copy");
		page.setLanguage("en");
		const tallies = () => document.querySelectorAll<HTMLElement>('[data-chrome-plugin="tally"]');
		assert.deepEqual(
			[...tallies()].map((each) => each.dataset.chromePluginState),
			["loaded", "shadowed"],
			"one row per folder, the shadowed copy last",
		);
		await page.loaded();
		await page.user.click(await hookOf("polls"));
		await waitFor(() =>
			assert.ok(
				document.querySelector("[data-chrome-plugin-view]")?.textContent?.includes('"pi.files" is reserved'),
			),
		);
		assert.equal(here(), viewAt(folderOf("polls")));
		await back();
		assert.equal(here(), LIST);
		await waitFor(() => assert.equal(tallies().length, 2));
		await page.loaded();
		await page.user.click(tallies()[1]!);
		assert.match((await present("[data-chrome-plugin-shadowed]")).textContent ?? "", /data\/plugins\/tally/);
		assert.equal(here(), viewAt(folderOf("tally", "shadowed")));
		// Its winner's view, by the winner's Chord name: the folder address moves to the name it holds.
		(await present("[data-chrome-plugin-shadowed] a")).focus();
		await page.user.keyboard("{Enter}");
		await waitFor(() => assert.equal(here(), viewAt(pluginNamed("acme.tally"))));
		assert.match((await present("[data-chrome-plugin-view]")).dataset.chromePluginRoot ?? "", /data\/plugins$/);
	});

	it("parses and formats every address of the route table, and refuses anything else", () => {
		const polls = ids.plugin("acme.polls");
		const suite = ids.pluginPath("acme-suite/polls");
		const table: [readonly string[], PluginsRoute][] = [
			[[], { kind: "list" }],
			[["policy"], { kind: "policy" }],
			[["plugin", "acme.polls"], { kind: "view", id: { kind: "plugin", name: polls } }],
			[
				["plugin", "acme.polls", "topic", "getting-started"],
				{ kind: "topic", id: { kind: "plugin", name: polls }, topic: "getting-started" },
			],
			[["folder", "acme-suite/polls"], { kind: "view", id: { kind: "folder", path: suite } }],
			[
				["folder", "acme-suite/polls", "topic", "a1"],
				{ kind: "topic", id: { kind: "folder", path: suite }, topic: "a1" },
			],
			[["shadowed", "acme-suite/polls"], { kind: "view", id: { kind: "shadowed", path: suite } }],
			[
				["shadowed", "acme-suite/polls", "topic", "x"],
				{ kind: "topic", id: { kind: "shadowed", path: suite }, topic: "x" },
			],
		];
		for (const [segments, value] of table) {
			assert.deepEqual(pluginsRoute.parse(segments), { value, inner: [] }, segments.join("/"));
			assert.deepEqual(pluginsRoute.format(value), segments, segments.join("/"));
		}
		for (const bad of [
			["policy", "x"],
			["plugin"],
			["thing", "x"],
			["plugin", ""],
			["plugin", "x", "topic"],
			["plugin", "x", "topic", "Bad_Topic"],
			["plugin", "x", "page", "y"],
			["plugin", "x", "topic", "y", "z"],
		])
			assert.equal(pluginsRoute.parse(bad), undefined, bad.join("/"));
		// A Chord name with a slash travels as one segment of the address.
		assert.equal(
			pluginsPath({ kind: "view", id: { kind: "folder", path: suite } }),
			"/-/folder/acme-suite%2Fpolls?app=pi.chrome.plugins",
		);
	});

	it("counts a plugin's page errors on its row, its state loaded, and lists them on its view, the newest first", async () => {
		// And one of no plugin, which none of this counts.
		const { lines, by } = await pageErrors("polls", ["first", "second"]);
		const page = await pluginsApp();
		await present('[data-chrome-plugin="polls"][data-chrome-plugin-page-errors="2"]');
		assert.equal((await hookOf("polls")).dataset.chromePluginState, "loaded", "it runs");
		await rowSays("polls", "2 page errors");
		await openView(page, "polls");
		await waitFor(() => assert.equal(document.querySelectorAll("[data-chrome-plugin-page-error]").length, 2));
		const said = [...document.querySelectorAll("[data-chrome-plugin-page-error]")].map(
			(each) => each.textContent ?? "",
		);
		assert.deepEqual(
			said.map((each) => /TypeError: broken (\w+)/.exec(each)?.[1]),
			["second", "first"],
		);
		const [newest] = said;
		// The place in its stack, and its head: the component, the same place, how often.
		const at = /at Row \(polls\/web\.tsx:(\d+:\d+)\)/.exec(newest!)?.[1];
		assert.equal(at?.split(":")[0], String(lines[1]), newest);
		assert.ok(newest!.startsWith(`Row · web.tsx:${at}3 times in 2 pages`), newest);
		assert.ok(newest!.includes(`From ${by} (owner)`), newest);
	});

	// Mario: "‹ Home" took a person who came from a session to Home. Back goes where they came from, and the frame's
	// menu (the corner's, a phone's ☰) offers Home at both widths, also in an app on a phone's home screen.
	for (const viewport of [DESKTOP, PHONE])
		it(`has no way up of its own from the list (${viewport.phone ? "phone" : "desktop"})`, async () => {
			const page = await pluginsApp({ viewport });
			await present("[data-chrome-plugins-list]");
			await page.loaded();
			assert.ok(document.querySelector("[data-chrome-plugin-up]") === null);
		});

	it("tells anyone but an owner the app isn't available to them", async () => {
		await pluginsApp({ as: "editor" });
		await present("[data-things-not-available]");
		assert.ok(document.querySelector("[data-chrome-plugins]") === null);
	});

	it("offers Apply with the server's count of what it would take, none when nothing is", async () => {
		const page = await pluginsApp();
		await hookOf("polls");
		await page.loaded();
		await nothingToApply();
		await waitFor(() => assert.equal(applyOffered(), undefined, "no Apply"));
		await rootFiles({ "polls/server.ts": EDITED, "folders/server.ts": EDITED });
		await waitFor(() => assert.equal(applyOffered(), "Apply 2 changes"));
		await applied();
		await waitFor(() => assert.equal(applyOffered(), undefined, "no Apply"));
	});

	/** What the open What changed says an Apply would take: each change's key and its row's words. */
	const changes = () =>
		[...document.querySelectorAll<HTMLElement>("[data-chrome-plugins-change]")].map((each) => [
			each.dataset.chromePluginsChange,
			each.textContent,
		]);

	it("shows What changed on demand: each change an Apply would take and why, read again as it changes, and what a restart loads", async () => {
		const native = await nativeSource();
		const pair = await pairSource();
		const page = await pluginsApp();
		await hookOf("polls");
		await page.loaded();
		await nothingToApply();
		const unbuilt = await unbuiltRepository();
		await dependencyUpdated(native);
		await dependencyUpdated(pair, { "one/server.ts": EDITED });
		const row = await present("[data-chrome-plugins-changes-row]");
		const count = () => document.querySelector("[data-chrome-plugins-changes-row]")?.textContent;
		await waitFor(() => assert.equal(count(), "What changed3 changes"));
		// The top is Apply's and Restart's: above the groups.
		assert.ok(
			(await present("[data-chrome-plugins-apply]")).compareDocumentPosition(
				await present("[data-chrome-plugins-group]"),
			) & Node.DOCUMENT_POSITION_FOLLOWING,
		);
		assert.deepEqual(callsOf(page, "changes"), [], "read only on demand");
		await page.loaded();
		await page.user.click(row);
		const owed = [
			[`${pair}/one`, "ana.onefiles changed · dependencies to install"],
			[unbuilt, "acme.unbuiltfiles changed · new version installed"],
			[`${pair}/two`, "ana.twodependencies to install"],
		];
		await waitFor(() => assert.deepEqual(changes(), owed));
		// What a restart loads, in the same sheet, with an Apply's beside it.
		assert.ok((await present("[data-chrome-plugins-restart-sheet]")).textContent?.includes("ana.native"));
		assert.equal(applyOffered(), "Apply 3 changes");
		await rootFiles({ "polls/words.ts": "export const words = [];\n" });
		await waitFor(() =>
			assert.ok(changes().some(([key, words]) => key === "polls" && words === "Pollsfiles changed")),
		);
		// The same count, another change, by one move: read again.
		await page.loaded();
		const counts = new Set<string | null | undefined>();
		const watching = new MutationObserver(() => counts.add(count()));
		watching.observe(document.body, { subtree: true, childList: true, characterData: true });
		await rootFileMoved("polls/words.ts", "folders/words.ts");
		const byKey = (rows: readonly (readonly (string | null | undefined)[])[]) =>
			rows.toSorted(([a], [b]) => (a! < b! ? -1 : 1));
		await waitFor(() =>
			assert.deepEqual(byKey(changes()), byKey([...owed, ["folders", "Foldersfiles changed"]]), "Polls' gone"),
		);
		watching.disconnect();
		assert.deepEqual([...counts], ["What changed4 changes"], "the count never moved");
		await back();
		await gone("[data-chrome-plugins-changes-sheet]");
	});

	it("says in What changed what earlier changes still owe: a plugin to turn on, one to turn off, one gone since, a source", async () => {
		const page = await pluginsApp();
		await hookOf("polls");
		await page.loaded();
		await nothingToApply();
		// One that doesn't build can't turn on; the open pages keep Polls' page code.
		await rootFiles({ "off/server.ts": "nothing that builds ((" });
		await pagesKeep();
		await piJson(JSON.stringify({ plugins: { on: ["acme.off"], off: ["acme.polls"] } }));
		await waitFor(() => assert.equal(applyOffered(), "Apply 2 changes"));
		await page.loaded();
		await page.user.click(await present("[data-chrome-plugins-changes-row]"));
		const said = (key: string) => changes().find(([change]) => change === key)?.[1] ?? "";
		await waitFor(() => assert.match(said("off"), /^Off.*turning on$/));
		await waitFor(() => assert.match(said("polls"), /^Polls.*turning off$/));
		await pagesTake();
		// The one to turn on is gone: what is added now waits with it, no plugin of it known yet.
		await rootFiles({ off: null });
		const source = await repository({ "plugin.json": manifest("quiz"), "server.ts": "SERVER" });
		await sourceAdded(source);
		await waitFor(() =>
			assert.ok(
				changes().some(
					([key, words]) => key?.startsWith("repository:") && words === `${source}new version installed`,
				),
				JSON.stringify(changes()),
			),
		);
		await applied();
		await waitFor(() => assert.deepEqual(changes(), [["name:acme.off", "acme.offturning on"]]));
	});

	it("says the server's status", async () => {
		const page = await pluginsApp();
		await page.loaded();
		await nothingToApply();
		await statusSays("No changes pending");
		await rootFiles({ "polls/server.ts": "nothing that builds ((", "folders/server.ts": "nor this ((" });
		await applied();
		await statusSays("2 plugins failed");
		assert.equal(applyOffered(), "Apply 2 changes");
		await rootFiles({ "polls/server.ts": EDITED, "folders/server.ts": EDITED });
		await applied();
		await statusSays("No changes pending");
		await page.loaded();
	});

	describe("switches", () => {
		it("groups the rows by where they come from: a switch, a required row without one, a locked one disabled", async () => {
			const installed = await installedRepository();
			await piJson(JSON.stringify({ plugins: { off: ["acme.tally"] } }));
			await applied();
			const page = await pluginsApp();
			await hookOf("polls");
			await present('[data-chrome-plugin="tally"][aria-disabled="true"]');
			await page.loaded();
			const groupOf = async (folder: string) =>
				(await hookOf(folder)).closest<HTMLElement>("[data-chrome-plugins-group]")?.dataset.chromePluginsGroup;
			assert.deepEqual(
				[...document.querySelectorAll<HTMLElement>("[data-chrome-plugins-group]")].map(
					({ dataset }) => dataset.chromePluginsGroup,
				),
				["yours", "earendil"],
			);
			assert.equal(await groupOf("polls"), "yours");
			assert.equal(await groupOf(installed), "yours", "one installed from git is the owner's too");
			assert.equal(await groupOf("chrome"), "earendil");
			assert.ok(
				(await present("[data-chrome-plugins-sources]")).compareDocumentPosition(
					await present("[data-chrome-plugins-group]"),
				) & Node.DOCUMENT_POSITION_FOLLOWING,
				"Add plugin and the update checks come before the groups",
			);
			await rowSays("folders", "What folders does");
			await rowSays("chrome", "Required");
			assert.ok((await rowOf("chrome")).querySelector('[role="switch"]') === null, "a required row has no switch");
			await rowSays("tally", "Set in pi.json");
			assert.equal(
				(await hookOf("chrome")).closest("a")?.getAttribute("href"),
				viewAt(pluginNamed("pi.chrome")),
				"a required row: a link to its view",
			);
			await openView(page, "folders");
			await present('[data-chrome-plugin-view="folders"]');
			assert.deepEqual(callsOf(page, "switch"), [], "the ⋯ switches nothing");
		});

		it("turns at once, Turning off… while its call is out, then the server's position", async () => {
			const page = await pluginsApp();
			const polls = await hookOf("polls");
			assert.equal(polls.getAttribute("aria-checked"), "true");
			await page.loaded();
			const turning = page.calls.hold(ControlPlugins, "switch");
			await page.user.click(polls);
			await waitFor(() => assert.equal(polls.getAttribute("aria-checked"), "false", "off at once"));
			await rowSays("polls", "Turning off…");
			assert.deepEqual((await turning.made).args[0], { plugins: ["acme.polls"], on: false });
			turning.release();
			await waitFor(async () => assert.ok(!((await rowOf("polls")).textContent ?? "").includes("Turning off…")));
			await page.loaded();
			await present('[data-chrome-plugin="polls"][data-chrome-plugin-state="off"]');
			assert.equal((await hookOf("polls")).getAttribute("aria-checked"), "false", "the server's position");
		});

		it("asks once for the plugins that need it: checked, them too; unchecked, the plugin alone", async () => {
			const page = await pluginsApp();
			await hookOf("folders");
			await page.loaded();
			await page.user.click(await hookOf("folders"));
			const confirm = await present("[data-chrome-plugins-also]");
			assert.ok(confirm.textContent?.includes("Turn off Folders?"));
			assert.ok(confirm.textContent?.includes("Also turn off Finder (they need it)"), confirm.textContent ?? "");
			assert.ok(confirm.textContent?.includes("Turn off 2 plugins"), "checked: the act counts them");
			await back();
			await gone("[data-chrome-plugins-also]");
			await page.loaded();
			await page.user.click(await hookOf("folders"));
			await page.user.click(await present("[data-chrome-plugins-also-row]"));
			await page.user.click(await page.screen.findByRole("button", { name: "Turn off Folders" }));
			await present('[data-chrome-plugin="folders"][data-chrome-plugin-state="off"]');
			assert.deepEqual(
				callsOf(page, "switch").at(-1)?.args,
				{ plugins: ["acme.folders"], on: false, others: "leave" },
				"others left",
			);
			assert.equal((await hookOf("finder")).getAttribute("aria-checked"), "true", "the one needing it stays on");
		});

		it("says a refusal in the row's line", async () => {
			const page = await pluginsApp();
			await hookOf("lost");
			await page.loaded();
			await page.user.click(await hookOf("lost"));
			await rowSays("lost", "acme.gone can't be switched: not installed.");
			assert.equal((await hookOf("lost")).getAttribute("aria-checked"), "false", "the guess dropped");
		});

		it("shows a plugin's switch in its own view: what locks it, and turning a free one", async () => {
			await piJson(JSON.stringify({ plugins: { off: ["acme.tally"] } }));
			await applied();
			const page = await pluginsApp({ address: viewAt(pluginNamed("acme.tally")) });
			const locked = await present('[data-chrome-plugin-switch="tally"][aria-disabled="true"]');
			await waitFor(() =>
				assert.ok(locked.closest("li")?.textContent?.includes("Set in pi.json"), "what locks it, in its line"),
			);
			navigate(viewAt(pluginNamed("acme.polls")));
			const turning = await present('[data-chrome-plugin-switch="polls"]');
			assert.equal(turning.closest("li")?.textContent, "Enabled", "the header alone describes the plugin");
			await page.loaded();
			await page.user.click(turning);
			await waitFor(() =>
				assert.deepEqual(callsOf(page, "switch"), [
					{ method: "switch", args: { plugins: ["acme.polls"], on: false } },
				]),
			);
			await present('[data-chrome-plugin-switch="polls"][aria-checked="false"]');
		});
	});
});
