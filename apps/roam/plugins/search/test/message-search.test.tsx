// The Search plugin contributes one command and runs a message query only on its page: over a session "Synthetic title" in
// a place "Synthetic project", its messages in the server's own index (`indexed-messages.node.ts`).

import assert from "node:assert/strict";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context, sessionOf } from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { type ComponentPage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { componentOf } from "@earendil-works/pi-roam/v1/web";
import { Commands } from "@earendil-works/pi-roam/v1/web/kit";
import { TranscriptEntryLink } from "@earendil-works/pi-roam/v1/web/transcript";
import { waitFor } from "@testing-library/dom";
import { menuClosed, menuRows, openMenu, pickRow } from "../../../test/command-menu.ts";
import { onPlatform } from "../../../test/platform.ts";
import { worldPage } from "../../../test/world-page.tsx";
import { SessionSearch } from "../contract.ts";
import { indexMessages } from "./indexed-messages.node.ts";

onPlatform("Win32");

const CONVERSATION = "37";

/** The person's page with the command menu, over the session's messages `messages`: each its text by its entry. */
async function opened(messages: Readonly<Record<number, string>>) {
	const { page, session } = await worldPage(
		{
			as: "owner",
			builtIns: ["things", "preferences", "commands", "search"],
			components: [
				componentOf(TranscriptEntryLink, ({ session, conversation, entry, children }) =>
					children(`/at/w/${session}/-/read/${conversation}/${entry}?app=example.viewer`),
				),
			],
		},
		async ({ pi, place }) => {
			const project = await place("Synthetic project", pi);
			const session = sessionOf(await place("Synthetic title", project, SessionWorkspace));
			// By entry: an object's whole-number keys come in their order.
			const indexed = Object.entries(messages).map(([entry, text]) => ({ entry: Number(entry), text }));
			await indexMessages(session, CONVERSATION, indexed);
			return { session };
		},
	);
	page.render(<div />);
	return { page, session };
}

/** The searches the page asked for, in order. */
const searches = (page: ComponentPage) =>
	page.calls.log.filter(({ method }) => method === "search").map(({ args }) => args[0]);

/** The texts of the results shown. */
const excerpts = () => Array.from(document.querySelectorAll("[data-search-excerpt]"), (each) => each.textContent);

async function field() {
	return waitFor(() => {
		const input = document.querySelector<HTMLInputElement>("[data-command-menu] input");
		assert.ok(input && input === document.activeElement);
		return input;
	});
}

async function openSearch(page: ComponentPage) {
	await openMenu(page, "Search messages…");
	await pickRow(page, "Search messages…");
	await page.screen.findByText("Search messages in all sessions");
	return field();
}

it("declares the command but offers no action without a transcript entry link provider", async () => {
	const page = await componentPage({ builtIns: ["things", "preferences", "commands", "search"] });
	page.render(<div />);
	const commands = (await page.host.registry(Commands, context)).value;
	assert.equal(commands.get("pi.search.messages")?.plugin, "search");
	await openMenu(page);
	assert.ok(!menuRows().includes("Search messages…"));
	await page.user.type(await field(), "deploy");
	assert.ok(!menuRows().some((title) => title.startsWith("Search messages")));
});

it("carries a typed query into message search only on pick, with a removable command chip", async () => {
	const { page } = await opened({ 80: "Deploy the fix" });
	await openMenu(page, "Search messages…");
	await page.user.type(await field(), "deploy");
	assert.equal(menuRows().at(-1), "Search messages for “deploy”");
	assert.deepEqual(searches(page), []);
	await pickRow(page, "Search messages for “deploy”");
	await page.screen.findByText("Deploy", { selector: "strong" });
	const input = await field();
	assert.equal(input.value, "deploy");
	assert.equal(document.querySelector("[data-command-chip]")?.textContent, "Search messages");
	assert.deepEqual(searches(page), [{ query: "deploy", limit: 36 }]);
	await page.user.clear(input);
	await page.user.keyboard("{Backspace}");
	await waitFor(() => assert.ok(menuRows().includes("Search messages…")));
	await page.user.type(await field(), "search messages");
	assert.equal(menuRows()[0], "Search messages…");
	assert.ok(!menuRows().some((title) => title.startsWith("Search messages for")));
	await pickRow(page, "Search messages…");
	await page.screen.findByText("Search messages in all sessions");
	assert.equal((await field()).value, "");
});

it("bolds whole query words and phrases while rendering the snippet as text", async () => {
	const snippet =
		"Keep the full opening sentence. Foo then bar. Foo-bar, CAFÉ, and Cafe\u0301, with no cafeteria. <b>literal</b>.";
	const { page } = await opened({ 80: snippet });
	await page.user.type(await openSearch(page), "foo/bar cafe");
	await page.screen.findByText("Foo-bar", { selector: "strong" });
	const excerpt = document.querySelector("[data-search-excerpt]");
	assert.ok(excerpt);
	assert.equal(excerpt.textContent, snippet);
	assert.deepEqual(
		[...excerpt.querySelectorAll("strong")].map((element) => element.textContent),
		["Foo-bar", "CAFÉ", "Cafe\u0301"],
	);
	assert.ok(excerpt.querySelector("b") === null);
});

it("bolds a Chinese word inside a sentence, and a Latin word written against it", async () => {
	const snippet = "数据库换成PostgreSQL，原因是并发写入更稳定";
	const { page } = await opened({ 80: snippet });
	await page.user.type(await openSearch(page), "postgresql 写入");
	await page.screen.findByText("写入", { selector: "strong" });
	const excerpt = document.querySelector("[data-search-excerpt]");
	assert.ok(excerpt);
	assert.equal(excerpt.textContent, snippet);
	assert.deepEqual(
		[...excerpt.querySelectorAll("strong")].map((element) => element.textContent),
		["PostgreSQL", "写入"],
	);
});

it("bolds only the uninterrupted occurrence of a Chinese word in the same excerpt", async () => {
	const snippet = "先解压，缩小图片，再压缩上传";
	const { page } = await opened({ 80: snippet });
	await page.user.type(await openSearch(page), "压缩");
	await page.screen.findByText("压缩", { selector: "strong" });
	const excerpt = document.querySelector("[data-search-excerpt]");
	assert.ok(excerpt);
	assert.equal(excerpt.textContent, snippet);
	assert.deepEqual(
		[...excerpt.querySelectorAll("strong")].map((element) => element.textContent),
		["压缩"],
	);
});

for (const outcome of ["success", "failure"] as const) {
	it(`drops an older query's ${outcome} after a newer query returns`, async () => {
		const text = "Same text <strong>newer</strong>";
		const { page, session } = await opened({ 1: "Expired result of an older query", 20: text, 80: text });
		const field = await openSearch(page);
		assert.deepEqual(searches(page), [], "blank input never asks");
		const older = page.calls.hold(SessionSearch, "search");
		await page.user.type(field, "  older  ");
		await page.screen.findByText("Searching…");
		await older.made;
		assert.deepEqual(searches(page), [{ query: "older", limit: 36 }]);
		// Replace the query without clearing it so both searches use the same hold.
		field.select();
		await page.user.keyboard("newer");
		await page.screen.findByText("2 results shown");
		assert.deepEqual(searches(page).at(-1), { query: "newer", limit: 36 });
		if (outcome === "success") older.release();
		else older.refuse(new Error("Expired error"));
		// The older search is over, and what came of it is drawn.
		await page.loaded();
		assert.deepEqual(excerpts(), [text, text]);
		assert.ok(page.screen.queryByText("Message search is unavailable.") === null);
		const results = Array.from(document.querySelectorAll<HTMLElement>("[data-search-hit]"));
		assert.deepEqual(
			results.map((link) => link.getAttribute("href")),
			[`/at/w/${session}/-/read/37/80?app=example.viewer`, `/at/w/${session}/-/read/37/20?app=example.viewer`],
		);
		for (const result of results) {
			assert.equal(result.querySelector("[data-search-title]")?.textContent, "Synthetic title · Synthetic project");
		}
		assert.ok(
			results.every((link) => !link.querySelector("time")),
			"no time for an undated message",
		);
		await page.user.click(results[1]!);
		await waitFor(() => assert.ok(location.href.endsWith("/-/read/37/20?app=example.viewer")));
	});
}

it("announces unavailable and empty separately, retries, and clears an in-flight query", async () => {
	const { page } = await opened({ 4: "Late result of a pending query" });
	const input = await openSearch(page);
	await page.user.type(input, "  ");
	assert.equal(searches(page).length, 0);
	page.calls.refuse(SessionSearch, "search", new Error("Offline"));
	await page.user.type(input, "empty");
	await page.screen.findByText("Message search is unavailable.");
	await page.user.click(page.screen.getByRole("button", { name: "Retry" }));
	await page.screen.findByText("No matching messages.");
	const pending = page.calls.hold(SessionSearch, "search");
	await page.user.clear(input);
	await page.user.type(input, "pending");
	await pending.made;
	assert.equal(searches(page).length, 3);
	await page.user.clear(input);
	assert.ok(document.activeElement === input);
	await page.screen.findByText("Search messages in all sessions");
	pending.release();
	// The search cleared away is over, and what came of it is drawn.
	await page.loaded();
	await page.screen.findByText("Search messages in all sessions");
	assert.deepEqual(excerpts(), []);
	await page.user.keyboard("{Escape}");
	await waitFor(menuClosed);
	const reopened = await openSearch(page);
	assert.equal(reopened.value, "");
	await page.user.click(page.screen.getByRole("button", { name: "Close" }));
	await waitFor(menuClosed);
});
