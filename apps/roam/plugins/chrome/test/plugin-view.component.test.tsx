// A plugin's view in the owner's Plugins app (`plugin-view.tsx`, `plugins-route.ts`) in a page of its own on the real
// server, over a plugin root of the case's (`plugins-root.ts`): a row's link (a switch's ⋯) to its plugin's view, one
// push, Back to the list; a deep link to a topic lands on it, "‹" goes up a step; a folder whose row holds a name moves to
// the name's address in place. The view's texts: README, Changelog and topics (paged) read when it shows, again when its
// row changes, an older answer dropped, a failure shown with Retry; why a text isn't shown, with its size where known;
// nothing read for the list. A plugin checked again, and the refusal of one that moved.
// roam-test: server plugins/chrome/test/plugins-root.ts

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ControlPlugins } from "@earendil-works/pi-roam/v1/control";
import { DESKTOP, PHONE } from "@earendil-works/pi-roam/v1/testing";
import type { ComponentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import { back, gone, here, present } from "../../../test/world-page.tsx";
import { callsOf, folderOf, LIST, pluginNamed, pluginsApp, viewAt } from "./plugins-app.tsx";
import { applied, outsideText, ownCopy, rootFiles } from "./plugins-case.node.ts";
import { manifest, SERVER } from "./plugins-root-files.ts";

/** Polls' view, by its name. */
const POLLS = pluginNamed("acme.polls");

/** The text the view shows of its README, Changelog or topic, once it is `text`. */
const shows = (which: "readme" | "changelog" | "topic", text: string | RegExp) =>
	waitFor(() => {
		const said = document.querySelector(`[data-chrome-plugin-text="${which}"]`)?.textContent ?? "";
		if (typeof text === "string") assert.equal(said.trim(), text);
		else assert.match(said, text);
	});

/** What the page read of plugins, each read once (StrictMode's replayed mount reads again), in the order of the words. */
const reads = (page: ComponentPage, from = 0) =>
	[
		...new Set(
			callsOf(page, "details", "file", "topics")
				.slice(from)
				.map(({ method, args }) => {
					const { plugin, file, after } = args as {
						readonly plugin: string;
						readonly file?: { readonly kind: string; readonly topic?: string };
						readonly after?: string | null;
					};
					return `${method} ${plugin} ${file?.topic ?? file?.kind ?? after ?? ""}`.trim();
				}),
		),
	].toSorted();

/** Every read of Polls' view. */
const ALL_OF_POLLS = ["details polls", "file polls changelog", "file polls readme", "topics polls"];

describe("the owner's Plugins page", () => {
	it("opens a plugin's view from its row in one push, its texts read then and not for the list, Back to the list", async () => {
		const page = await pluginsApp();
		await present('[data-chrome-plugin="polls"]');
		await page.loaded();
		assert.deepEqual(reads(page), [], "nothing read for the list");
		const moves = page.moves.length;
		// A plugin with a switch: the row's press turns it, its ⋯ opens its view.
		await page.user.click((await present('[data-chrome-plugin="polls"]')).closest("li")!.querySelector("a")!);
		const at = viewAt(POLLS);
		await waitFor(() => assert.equal(here(), at));
		assert.deepEqual(page.moves.slice(moves), [{ kind: "push", to: at }], "one push");
		await shows("changelog", /Faster/);
		assert.equal(
			document.querySelector('[data-chrome-plugin-text="readme"] em')?.textContent,
			"workspace",
			"rendered",
		);
		const view = (await present("[data-chrome-plugin-view]")).textContent ?? "";
		assert.ok(view.includes("Polls") && view.includes("1.2.0"), view);
		assert.match((await present("[data-chrome-plugin-warnings]")).textContent ?? "", /"nope" is no icon/);
		assert.match((await present('[data-chrome-plugin-names="requires"]')).textContent ?? "", /pi\.files|Files/);
		// It has no package.json: nothing says which Pi Roam it is for.
		assert.match(
			(await present('[data-chrome-plugin-names="written-for"]')).textContent ?? "",
			/^Written for.*gets Pi Roam 1\.12\.0's contracts/,
		);
		assert.deepEqual(reads(page), ALL_OF_POLLS);
		// A topic opens its own address, Back goes back.
		await page.loaded();
		await page.user.click(await present('[data-chrome-plugin-topic="getting-started"]'));
		await shows("topic", "Topic getting-started");
		await back();
		assert.equal(here(), at);
		await back();
		assert.equal(here(), LIST);
		await present('[data-chrome-plugin="polls"]');
	});

	for (const viewport of [DESKTOP, PHONE])
		it(`lands on a topic from a deep link, its way up the plugin's view, then the list (${viewport.phone ? "phone" : "desktop"})`, async () => {
			const page = await pluginsApp({ address: viewAt(POLLS, "votes"), viewport });
			await shows("topic", "Topic votes");
			await page.loaded();
			assert.deepEqual(reads(page), ["file polls votes"], "only the topic read");
			await page.user.click(await present("[data-chrome-plugin-up]"));
			await waitFor(() => assert.equal(here(), viewAt(POLLS)));
			await shows("readme", /Votes in a workspace/);
			await page.loaded();
			await page.user.click(await present("[data-chrome-plugin-up]"));
			await waitFor(() => assert.equal(here(), LIST));
		});

	it("checks a plugin again from its view: its texts read again once applied, a refusal in words with Apply", async () => {
		const page = await pluginsApp({ address: viewAt(folderOf("broken")) });
		await present("[data-chrome-plugin-check-again]");
		await waitFor(() => assert.ok(reads(page).includes("details broken")));
		await page.loaded();
		const before = callsOf(page, "details").length;
		await page.user.click(await present("[data-chrome-plugin-check-again]"));
		await waitFor(() => assert.ok(callsOf(page, "details").length > before, "read again"));
		assert.equal(callsOf(page, "recheck").length, 1);
		await page.loaded();
		assert.ok(document.querySelector("[data-chrome-plugin-check-refused]") === null, "nothing refused");
	});

	it("says a plugin that moved can't be checked alone, with Apply", async () => {
		const page = await pluginsApp({ address: viewAt(pluginNamed("acme.tally")) });
		await present("[data-chrome-plugin-check-again]");
		await page.loaded();
		// Its folder moved since it was applied.
		await rootFiles({ tally: null, "moved/plugin.json": manifest("tally"), "moved/server.ts": SERVER });
		await page.user.click(await present("[data-chrome-plugin-check-again]"));
		assert.equal(
			(await present('[data-chrome-plugin-check-refused="moved"]')).textContent,
			"This plugin moved to another folder since it was applied: Apply delivers both.",
		);
		await present("[data-chrome-plugin-check-apply]");
	});

	it("offers no Check again on a copy Chord shadowed", async () => {
		await ownCopy("tally");
		await applied();
		const page = await pluginsApp({ address: viewAt(folderOf("tally", "shadowed")) });
		await present("[data-chrome-plugin-shadowed]");
		await page.loaded();
		assert.ok(document.querySelector("[data-chrome-plugin-check-again]") === null);
	});

	it("moves a folder's address to its plugin's name in place once its row holds the name", async () => {
		await rootFiles({ "broken/docs/votes.md": "Topic votes\n" });
		const page = await pluginsApp({ address: viewAt(folderOf("broken"), "votes") });
		await present('[data-chrome-plugin-topic-view="votes"]');
		await page.loaded();
		const moves = page.moves.length;
		const index = navigation.currentEntry!.index;
		// Fixed: it holds its name now.
		await rootFiles({ "broken/plugin.json": manifest("broken") });
		await applied();
		const at = viewAt(pluginNamed("acme.broken"), "votes");
		await waitFor(() => assert.equal(here(), at));
		assert.deepEqual(page.moves.slice(moves), [{ kind: "replace", to: at }], "in place");
		assert.equal(navigation.currentEntry!.index, index, "no new entry");
		await present('[data-chrome-plugin-topic-view="votes"]');
	});

	// Astra, final review of ERNDL-1838: the aborted read's error stood beside the new README.
	it("shows no failure of a read a row's change superseded", async () => {
		const page = await pluginsApp({ address: viewAt(POLLS) });
		await shows("readme", /Votes/);
		await page.loaded();
		// The row changes twice: the read the first change asks for is out as the second comes.
		const superseded = page.calls.hold(ControlPlugins, "details");
		await rootFiles({ "polls/server.ts": `${SERVER}// edited\n`, "polls/README.md": "Current\n" });
		await superseded.made;
		await applied();
		await shows("readme", "Current");
		superseded.refuse(new Error("the disk is gone"));
		await page.loaded();
		assert.ok(document.querySelector("[data-chrome-plugin-failed]") === null, "no failure shown");
		await shows("readme", "Current");
	});

	it("reads the texts again when its row changes, dropping an answer it no longer waits for", async () => {
		const page = await pluginsApp({ address: viewAt(POLLS) });
		await shows("readme", /Votes/);
		await page.loaded();
		const before = callsOf(page, "details", "file", "topics").length;
		// The row changes: read again, that read of the README held back.
		const late = page.calls.hold(ControlPlugins, "file");
		await rootFiles({ "polls/README.md": "First\n", "polls/server.ts": `${SERVER}// once\n` });
		assert.deepEqual(((await late.made).args[0] as { file: object }).file, { kind: "readme" });
		// It changes again: what the first one asked, coming later, is not shown.
		await rootFiles({ "polls/README.md": "Second\n" });
		await applied();
		await shows("readme", "Second");
		await rootFiles({ "polls/README.md": "Late\n" });
		late.release();
		await page.loaded();
		await shows("readme", "Second");
		assert.deepEqual(reads(page, before), ALL_OF_POLLS, "each read again");
	});

	it("shows a failed read with Retry, which reads again", async () => {
		// StrictMode's replayed mount reads twice: the first is aborted, the second fails.
		const page = await pluginsApp();
		await present('[data-chrome-plugin="polls"]');
		await page.loaded();
		page.calls.refuse(ControlPlugins, "details", new Error("the disk is gone"));
		page.calls.refuse(ControlPlugins, "details", new Error("the disk is gone"));
		await page.user.click((await present('[data-chrome-plugin="polls"]')).closest("li")!.querySelector("a")!);
		await page.user.click(await present("[data-chrome-plugin-retry]"));
		await shows("readme", /Votes/);
		await gone("[data-chrome-plugin-retry]");
	});

	it("says why a text isn't shown, with its size where known, and pages its topics", async () => {
		// More topics than a page of them, the last one a link out of the folder.
		const topics = Array.from({ length: 500 }, (_, n) => `t${String(n).padStart(3, "0")}`);
		await outsideText("polls/CHANGELOG.md");
		await rootFiles({
			"polls/README.md": "x".repeat(1_400_000),
			"polls/docs": null,
			...Object.fromEntries(topics.map((topic) => [`polls/docs/${topic}.md`, topic])),
		});
		await outsideText("polls/docs/z.md");
		const page = await pluginsApp({ address: viewAt(POLLS) });
		assert.equal(
			(await present('[data-chrome-plugin-unshown="readme"]')).textContent,
			"Too large to show here (1.4 MB)",
		);
		assert.equal(
			(await present('[data-chrome-plugin-unshown="changelog"]')).textContent,
			"Outside the plugin's folder",
		);
		await page.loaded();
		await page.user.click(await present("[data-chrome-plugin-more-topics]"));
		assert.match((await present('[data-chrome-plugin-topic="z"]')).textContent ?? "", /Outside the plugin's folder/);
		await present('[data-chrome-plugin-topic="t000"]');
		assert.ok(document.querySelector("[data-chrome-plugin-more-topics]") === null);
		assert.ok(reads(page).includes("topics polls t499"), reads(page).join());
	});
});
