// Add plugin on the Plugins page (`add-plugin.tsx`) in a page of its own on the real server, the sources git
// repositories and folders of the case's (`plugins-case.node.ts`): a lookup shows the preview (its plugins, what they
// require and how it stands, the trust line), what comes with it under it, and Install installs its ticket, turning on
// the offered plugins left checked; an install that went through closes the sheet, one that wasn't rolled out says why
// in it; a refusal and a source added already say so and offer no Install; an edit of the field takes the preview
// away; Back closes the sheet; a preview replaced or left in a closed sheet has its ticket dropped.
// roam-test: server plugins/chrome/test/plugins-root.ts

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ControlPlugins } from "@earendil-works/pi-roam/v1/control";
import type { ComponentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import { back, gone, present } from "../../../test/world-page.tsx";
import { callsOf, pluginsApp } from "./plugins-app.tsx";
import {
	commitOf,
	folderOfFiles,
	gitGone,
	repository,
	repositoryMoves,
	sourceAdded,
	stagedPlugins,
} from "./plugins-case.node.ts";
import { manifest } from "./plugins-root-files.ts";

/** Quiz: a plugin requiring pi.files (on) and acme.off (off, offered). */
const QUIZ = {
	"plugin.json": manifest("quiz", { requires: ["pi.files", "acme.off"] }),
	"server.ts": "SERVER",
};

/** A folder with the plugin acme.`name` in it: its path, as an owner writes it. */
const folder = (name: string) => folderOfFiles(name, { "plugin.json": manifest(name), "server.ts": "SERVER" });

/** The sheet's text. */
const sheetSays = (words: string) =>
	waitFor(async () => {
		const said = (await present("[data-chrome-add-plugin-sheet]")).textContent ?? "";
		assert.ok(said.includes(words), said);
	});

/** The page, its Add plugin at hand. */
async function opened(): Promise<ComponentPage> {
	const page = await pluginsApp();
	await present("[data-chrome-add-plugin]");
	await page.loaded();
	return page;
}

/** Opens Add plugin's sheet and looks `source` up. */
async function lookUp(page: ComponentPage, source: string): Promise<void> {
	await page.user.click(await present("[data-chrome-add-plugin]"));
	await page.user.type(await present("[data-chrome-add-plugin-source]"), source);
	await page.user.click(await present("[data-chrome-add-plugin-look]"));
}

/** Goes back, which closes the sheet. */
async function sheetBack(): Promise<void> {
	await back();
	await gone("[data-chrome-add-plugin-sheet]");
}

/** How often the page asked to drop a preview. */
const cancels = (page: ComponentPage) => callsOf(page, "cancel").length;

/** The plugins whose previews' copies the server keeps, once they are `names`. */
const kept = (names: readonly string[]) =>
	waitFor(async () => assert.deepEqual([...(await stagedPlugins())].sort(), [...names].sort()));

/** A repository of the plugin acme.`name`. */
const plain = (name: string) => repository({ "plugin.json": manifest(name), "server.ts": "SERVER" });

describe("Add plugin", () => {
	it("looks a source up, shows its preview, and installs its ticket with the offered plugins it leaves on", async () => {
		const source = await repository(QUIZ);
		const page = await opened();
		const at = navigation.currentEntry!.index;
		await lookUp(page, source);
		const text = (await present(`[data-chrome-add-plugin-preview="${source}"]`)).textContent ?? "";
		for (const said of [
			`${source}, version ${(await commitOf(source)).slice(0, 7)}`,
			"Quiz 1.2.0",
			"What quiz does",
			"Requires pi.files (on)",
			"Requires acme.off (off)",
			"Its server code runs on the server's machine with access to all of this Pi's data.",
		])
			assert.ok(text.includes(said), `the preview says ${said}: ${text}`);
		assert.deepEqual(callsOf(page, "lookUp"), [{ method: "lookUp", args: { source } }]);
		await page.loaded();
		await page.user.click(await present("[data-chrome-add-plugin-install]"));
		await gone("[data-chrome-add-plugin-sheet]");
		await waitFor(() => assert.equal(navigation.currentEntry!.index, at));
		const { ticket, turnOn } = callsOf(page, "install")[0]!.args as { ticket: string; turnOn: readonly string[] };
		assert.ok(ticket.length > 0);
		assert.deepEqual(turnOn, ["acme.off"]);
		await present('[data-chrome-plugin="off"][data-chrome-plugin-state="loaded"]');
		await waitFor(() =>
			assert.ok(
				[...document.querySelectorAll("li")].some((row) => row.textContent?.includes(`${source} · What quiz does`)),
				"its plugin runs",
			),
		);
		assert.equal(cancels(page), 0, "what it installed is never dropped");
	});

	it("shows what comes with it, installed or updated, and installs all of it with one Install", async () => {
		const votes = await repository({ "plugin.json": manifest("votes"), "server.ts": "SERVER" });
		const marks = await plain("marks");
		await sourceAdded(marks);
		const before = (await commitOf(marks)).slice(0, 7);
		const after = await repositoryMoves(marks, { "plugin.json": manifest("marks", { version: "2.0.0" }) });
		const source = await repository({
			"plugin.json": manifest("quiz", {
				requires: ["acme.votes", "acme.marks"],
				requiresFrom: { "acme.votes": { source: votes }, "acme.marks": { source: marks, atLeast: "2.0.0" } },
			}),
			"server.ts": "SERVER",
		});
		const page = await opened();
		await lookUp(page, source);
		const text = (await present(`[data-chrome-add-plugin-preview="${source}"]`)).textContent ?? "";
		const said = [
			"Quiz 1.2.0",
			"Requires acme.votes (installed with it)",
			"Requires acme.marks (updated with it)",
			"Comes with it",
			`${votes}, version ${(await commitOf(votes)).slice(0, 7)}`,
			"Votes 1.2.0",
			`${marks}, updated from ${before} to ${after}`,
			"Marks 2.0.0",
			"The server code of all of them runs on the server's machine",
		];
		const places = said.map((each) => text.indexOf(each));
		assert.ok(
			places.every((place, at) => place > (places[at - 1] ?? -1)),
			`${JSON.stringify(places)} in ${text}`,
		);
		await page.loaded();
		await page.user.click(await present("[data-chrome-add-plugin-install]"));
		await gone("[data-chrome-add-plugin-sheet]");
		assert.equal(callsOf(page, "install").length, 1);
		for (const label of [source, votes, marks])
			await waitFor(() =>
				assert.ok(
					[...document.querySelectorAll("li")].some((row) => row.textContent?.includes(`${label} · What`)),
					label,
				),
			);
	});

	it("says who needs a plugin that can't be had, with no Install", async () => {
		// A repository that holds another plugin than the one it is named for.
		const other = await plain("ballots");
		const page = await opened();
		const requiresFrom = { "acme.votes": { source: other } };
		const source = await repository({
			"plugin.json": manifest("quiz", { requires: ["acme.votes"], requiresFrom }),
			"server.ts": "SERVER",
		});
		await lookUp(page, source);
		await sheetSays(`${other} doesn't hold acme.votes, which acme.quiz requires`);
		assert.ok(document.querySelector("[data-chrome-add-plugin-install]") === null);
		await kept([]);
	});

	it("turns on none of the offered plugins the owner unchecked", async () => {
		const source = await repository(QUIZ);
		const page = await opened();
		await lookUp(page, source);
		await page.user.click(await present('[data-chrome-add-plugin-turn-on="acme.off"]'));
		await page.user.click(await present("[data-chrome-add-plugin-install]"));
		// Installed by the preview's ticket: the server takes no other.
		await gone("[data-chrome-add-plugin-sheet]");
		const installs = callsOf(page, "install").map(({ args }) => args as { readonly turnOn: readonly string[] });
		assert.deepEqual(
			installs.map(({ turnOn }) => turnOn),
			[[]],
		);
		await present('[data-chrome-plugin^="git-quiz-"]');
		await page.loaded();
		assert.equal((await present('[data-chrome-plugin="off"]')).dataset.chromePluginState, "off", "left off");
	});

	it("says a refused install's why in the sheet", async () => {
		const source = await repository(QUIZ);
		const page = await opened();
		await lookUp(page, source);
		await present("[data-chrome-add-plugin-install]");
		// Another page of the owner's adds it meanwhile.
		await sourceAdded(source);
		await page.loaded();
		await page.user.click(await present("[data-chrome-add-plugin-install]"));
		await sheetSays(`${source} is listed already`);
	});

	it("says why an install isn't running everywhere yet, and keeps the sheet", async () => {
		const source = await repository({ ...QUIZ, "server.ts": "nothing that builds ((" });
		const page = await opened();
		await lookUp(page, source);
		await page.user.click(await present("[data-chrome-add-plugin-install]"));
		await sheetSays("Not running everywhere yet: ");
		await sheetSays("server facet failed to build. Apply tries again.");
	});

	it("says a refusal and a source added already, with no Install", async () => {
		const source = await repository(QUIZ);
		await sourceAdded(source);
		const page = await opened();
		await lookUp(page, source);
		await present("[data-chrome-add-plugin-listed]");
		assert.ok(document.querySelector("[data-chrome-add-plugin-install]") === null);
		await page.loaded();
		const field = await present("[data-chrome-add-plugin-source]");
		await page.user.clear(field);
		await page.user.type(field, "https://ana:tok@github.com/acme/suite");
		await page.user.click(await present("[data-chrome-add-plugin-look]"));
		await sheetSays("credentials go in git's credential helper");
		assert.ok(document.querySelector("[data-chrome-add-plugin-install]") === null);
	});

	it("takes the preview away once the field says something else, and closes on Back", async () => {
		const page = await opened();
		const at = navigation.currentEntry!.index;
		await lookUp(page, await folder("quiz"));
		await present("[data-chrome-add-plugin-preview]");
		await page.loaded();
		await page.user.type(await present("[data-chrome-add-plugin-source]"), "@2");
		await gone("[data-chrome-add-plugin-preview]");
		await present("[data-chrome-add-plugin-look]");
		await sheetBack();
		await waitFor(() => assert.equal(navigation.currentEntry!.index, at));
	});

	// Astra, ERNDL-1737 review r6 (1): a preview answering after its sheet closed, or a second sheet closed while the
	// first one's cancel was still out, kept its copy for the hour.
	it("drops a preview that answers after its sheet closed, and each closed sheet's ticket while another cancel is out", async () => {
		const [a, b, c] = [await plain("aa"), await plain("bb"), await plain("cc")];
		const page = await opened();
		const late = page.calls.hold(ControlPlugins, "lookUp");
		await lookUp(page, a);
		await late.made;
		await sheetBack();
		await lookUp(page, b);
		await present("[data-chrome-add-plugin-preview]");
		await kept(["acme.bb"]);
		const dropping = page.calls.hold(ControlPlugins, "cancel");
		await sheetBack();
		await dropping.made;
		await lookUp(page, c);
		await present("[data-chrome-add-plugin-preview]");
		await sheetBack();
		// Not held back by b's cancel, still out.
		await waitFor(() => assert.equal(cancels(page), 2));
		await kept(["acme.bb"]);
		late.release();
		// Dropped on arrival: its sheet had ended.
		await waitFor(() => assert.equal(cancels(page), 3));
		await kept(["acme.bb"]);
		dropping.release();
		await kept([]);
	});

	// Astra, ERNDL-1737 review r8: a closed sheet's late preview waited for the next sheet to close.
	it("declines a preview answering after its sheet closed at once, while another sheet shows", async () => {
		const page = await opened();
		const late = page.calls.hold(ControlPlugins, "lookUp");
		await lookUp(page, await plain("aa"));
		await late.made;
		await sheetBack();
		await page.user.click(await present("[data-chrome-add-plugin]"));
		await present("[data-chrome-add-plugin-source]");
		late.release();
		// Before the sheet shown now closes.
		await waitFor(() => assert.equal(cancels(page), 1));
		await kept([]);
		assert.ok(document.querySelector("[data-chrome-add-plugin-sheet]") !== null);
	});

	// Astra, ERNDL-1737 review r7: a double press queued behind a close opened two openings; the shown one's preview was
	// never declined, since the other one's end ran.
	it("declines the shown preview on Back after a double press waited behind a close", async () => {
		const source = await plain("aa");
		const page = await opened();
		await page.user.click(await present("[data-chrome-add-plugin]"));
		await present("[data-chrome-add-plugin-source]");
		// The close's traversal held, as one on its way: the presses wait behind it.
		const real = navigation.traverseTo;
		const gate = Promise.withResolvers<void>();
		navigation.traverseTo = (key, options) => {
			// The held traversal's own entry once it commits.
			const committed = gate.promise.then(() => real.call(navigation, key, options).committed!);
			return { committed, finished: committed };
		};
		try {
			await page.user.click(await present("[data-sheet-close]"));
			await gone("[data-chrome-add-plugin-source]");
			await page.user.click(await present("[data-chrome-add-plugin]"));
			await page.user.click(await present("[data-chrome-add-plugin]"));
		} finally {
			navigation.traverseTo = real;
			gate.resolve();
		}
		await page.user.type(await present("[data-chrome-add-plugin-source]"), source);
		await page.user.click(await present("[data-chrome-add-plugin-look]"));
		await present("[data-chrome-add-plugin-install]");
		await back();
		await waitFor(() => assert.equal(cancels(page), 1));
		await kept([]);
	});

	// Astra, ERNDL-1737 review r6 (2): the field edited back to a replaced preview's text offered its cancelled ticket.
	it("never offers a replaced preview again, also once the field says its text again", async () => {
		const source = await plain("aa");
		const page = await opened();
		await lookUp(page, source);
		await present("[data-chrome-add-plugin-install]");
		await page.loaded();
		const field = (await present("[data-chrome-add-plugin-source]")) as HTMLInputElement;
		await page.user.click(field);
		await page.user.keyboard("{End}@main");
		const second = page.calls.hold(ControlPlugins, "lookUp");
		await page.user.click(await present("[data-chrome-add-plugin-look]"));
		await second.made;
		await waitFor(() => assert.equal(cancels(page), 1));
		await page.user.click(field);
		await page.user.keyboard("{End}{Backspace}{Backspace}{Backspace}{Backspace}{Backspace}");
		assert.equal(field.value, source);
		assert.ok(
			document.querySelector("[data-chrome-add-plugin-install]") === null,
			"no Install for the cancelled one",
		);
		second.release();
		await page.loaded();
		assert.equal(callsOf(page, "install").length, 0);
	});

	// Design §2.3 (Opus, ERNDL-1737 5a/5b review S3): a declined preview's copy waited for its hour.
	it("drops the ticket of a preview it replaces or the sheet closes on", async () => {
		const source = await plain("aa");
		const page = await opened();
		await lookUp(page, source);
		await present("[data-chrome-add-plugin-preview]");
		await kept(["acme.aa"]);
		await page.loaded();
		await page.user.click(await present("[data-chrome-add-plugin-source]"));
		await page.user.keyboard("{End}@main");
		await page.user.click(await present("[data-chrome-add-plugin-look]"));
		await waitFor(() =>
			assert.deepEqual(callsOf(page, "lookUp").at(-1), { method: "lookUp", args: { source: `${source}@main` } }),
		);
		await present("[data-chrome-add-plugin-preview]");
		await kept(["acme.aa"]);
		await sheetBack();
		await kept([]);
		assert.deepEqual(
			callsOf(page, "lookUp", "cancel").map(({ method }) => method),
			["lookUp", "cancel", "lookUp", "cancel"],
		);
	});

	it("says to install git first where there is none, with a link that opens beside Pi", async () => {
		const page = await opened();
		await gitGone();
		await lookUp(page, "git:git.test/acme/polls");
		await sheetSays("needs git, which isn't installed on the computer Pi runs on. Install git first");
		const link = (await present("[data-chrome-add-plugin-sheet] [data-chrome-problem-link]")) as HTMLAnchorElement;
		assert.match(link.href, /^https:\/\/git-scm\.com\/install\/(mac|linux)$/);
		assert.equal(link.textContent, link.href);
		assert.deepEqual([link.target, link.rel], ["_blank", "noopener noreferrer"]);
		assert.equal(link.closest("[role=alert]")?.querySelectorAll("a").length, 1);
	});
});
