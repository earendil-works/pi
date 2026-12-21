// The Search plugin contributes one command and runs a message query only on its page.

import assert from "node:assert/strict";
import { it } from "node:test";
import { allow, type Context, constant, BACKGROUND_CONTEXT as context, untilAborted } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { componentOf } from "@earendil-works/pi-roam/v1/web";
import { Commands } from "@earendil-works/pi-roam/v1/web/kit";
import { TranscriptEntryLink } from "@earendil-works/pi-roam/v1/web/transcript";
import { waitFor } from "@testing-library/dom";
import { menuClosed, menuRows, openMenu, pickRow, piKeysStandIn } from "../../../test/command-menu-rows.ts";
import { onPlatform } from "../../../test/platform.ts";
import { type SearchHit, type SearchQuery, SessionSearch } from "../contract.ts";

onPlatform("Win32");

const PLACE = {
	title: "Synthetic title",
	path: [{ workspace: ids.workspace("project"), kind: ids.kind("example.project"), name: "Synthetic project" }],
	placement: { kind: "live" },
} as const;
const CONVERSATION = ids.conversation("37");

function hit(entry: number, snippet: string): SearchHit {
	return {
		session: ids.session("example-session"),
		conversation: CONVERSATION,
		entry: ids.entry(entry),
		role: "user",
		messageAt: ids.epochMs(0),
		snippet,
		place: { ...PLACE, path: [...PLACE.path] },
	};
}

async function standIn(search: (query: SearchQuery, ctx: Context) => Promise<SearchHit[]>) {
	const page = await pageStandIns(
		{
			builtIns: ["things", "preferences", "commands", "search"],
			components: [
				componentOf(TranscriptEntryLink, ({ session, conversation, entry, children }) =>
					children(`/at/w/${session}/-/read/${conversation}/${entry}?app=example.viewer`),
				),
			],
			serve: [
				piKeysStandIn(),
				{
					serve: (host) => {
						host.serve(SessionSearch, () => ({ search }), {
							admit: (_params, principal) => {
								assert.equal(principal.kind, "person");
								return constant(allow({ person: principal.person }));
							},
						});
					},
				},
			],
		},
		context,
	);
	page.render(<div />);
	return page;
}

async function field() {
	return waitFor(() => {
		const input = document.querySelector<HTMLInputElement>("[data-command-menu] input");
		assert.ok(input && input === document.activeElement);
		return input;
	});
}

async function openSearch(page: PageStandIns) {
	await openMenu(page, "Search messages…");
	await pickRow(page, "Search messages…");
	await page.screen.findByText("Search messages in all sessions");
	return field();
}

it("declares the command but offers no action without a transcript entry link provider", async () => {
	const page = await pageStandIns(
		{ builtIns: ["things", "preferences", "commands", "search"], serve: [piKeysStandIn()] },
		context,
	);
	try {
		page.render(<div />);
		const commands = (await page.host.registry(Commands, context)).value;
		assert.equal(commands.get("pi.search.messages")?.plugin, "search");
		await openMenu(page);
		assert.ok(!menuRows().includes("Search messages…"));
		await page.user.type(await field(), "deploy");
		assert.ok(!menuRows().some((title) => title.startsWith("Search messages")));
		assert.deepEqual(page.errors, []);
	} finally {
		await page.close(context);
	}
});

it("carries a typed query into message search only on pick, with a removable command chip", async () => {
	const calls: string[] = [];
	const page = await standIn(async ({ query }) => {
		calls.push(query);
		return [hit(80, "Deploy the fix")];
	});
	try {
		await openMenu(page, "Search messages…");
		await page.user.type(await field(), "deploy");
		assert.equal(menuRows().at(-1), "Search messages for “deploy”");
		assert.deepEqual(calls, []);
		await pickRow(page, "Search messages for “deploy”");
		await page.screen.findByText("Deploy", { selector: "strong" });
		const input = await field();
		assert.equal(input.value, "deploy");
		assert.equal(document.querySelector("[data-command-chip]")?.textContent, "Search messages");
		assert.deepEqual(calls, ["deploy"]);
		await page.user.clear(input);
		await page.user.keyboard("{Backspace}");
		await waitFor(() => assert.ok(menuRows().includes("Search messages…")));
		await page.user.type(await field(), "search messages");
		assert.equal(menuRows()[0], "Search messages…");
		assert.ok(!menuRows().some((title) => title.startsWith("Search messages for")));
		await pickRow(page, "Search messages…");
		await page.screen.findByText("Search messages in all sessions");
		assert.equal((await field()).value, "");
		assert.deepEqual(page.errors, []);
	} finally {
		await page.close(context);
	}
});

it("bolds whole query words and phrases while rendering the snippet as text", async () => {
	const snippet =
		"Keep the full opening sentence. Foo then bar. Foo-bar, CAFÉ, and Cafe\u0301, with no cafeteria. <b>literal</b>.";
	const page = await standIn(async ({ query }) => (query === "foo/bar cafe" ? [hit(80, snippet)] : []));
	try {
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
		assert.deepEqual(page.errors, []);
	} finally {
		await page.close(context);
	}
});

for (const outcome of ["success", "failure"] as const) {
	it(`drops an older query's ${outcome} after a newer query returns`, async () => {
		const older = Promise.withResolvers<Context>();
		const delayed = Promise.withResolvers<SearchHit[]>();
		const calls: SearchQuery[] = [];
		const page = await standIn(async (query, ctx) => {
			calls.push(query);
			if (query.query === "older") {
				older.resolve(ctx);
				return delayed.promise;
			}
			return [hit(80, "Same text <strong>here</strong>"), hit(20, "Same text <strong>here</strong>")];
		});
		try {
			const field = await openSearch(page);
			assert.deepEqual(calls, [], "blank input never asks");
			await page.user.type(field, "  older  ");
			await page.screen.findByText("Searching…");
			const firstCall = await older.promise;
			assert.deepEqual(calls, [{ query: "older", limit: 36 }]);
			// Replace the query without clearing it so both searches use the same hold.
			await page.user.type(field, "newer", { initialSelectionStart: 0, initialSelectionEnd: field.value.length });
			await page.screen.findByText("2 results shown");
			assert.deepEqual(calls.at(-1), { query: "newer", limit: 36 });
			// Once the server sees the cancellation, Chord has already ended the call on the page.
			await untilAborted(firstCall);
			if (outcome === "success") delayed.resolve([hit(1, "Expired result")]);
			else delayed.reject(new Error("Expired error"));
			assert.equal(page.screen.getAllByText("Same text <strong>here</strong>").length, 2);
			assert.ok(page.screen.queryByText("Expired result") === null);
			assert.ok(page.screen.queryByText("Message search is unavailable.") === null);
			const results = Array.from(document.querySelectorAll<HTMLElement>("[data-search-hit]"));
			assert.deepEqual(
				results.map((link) => link.getAttribute("href")),
				[
					"/at/w/example-session/-/read/37/80?app=example.viewer",
					"/at/w/example-session/-/read/37/20?app=example.viewer",
				],
			);
			for (const result of results) {
				assert.equal(
					result.querySelector("[data-search-title]")?.textContent,
					"Synthetic title · Synthetic project",
				);
			}
			assert.ok(
				results.every((link) => !link.querySelector("time")),
				"no time for an undated message",
			);
			await page.user.click(results[1]!);
			await waitFor(() => assert.ok(page.history.url.endsWith("/-/read/37/20?app=example.viewer")));
			assert.deepEqual(page.errors, []);
		} finally {
			delayed.resolve([]);
			await page.close(context);
		}
	});
}

it("announces unavailable and empty separately, retries, and clears an in-flight query", async () => {
	const started = Promise.withResolvers<Context>();
	const pending = Promise.withResolvers<SearchHit[]>();
	let calls = 0;
	const page = await standIn(async ({ query }, ctx) => {
		calls++;
		if (query === "pending") {
			started.resolve(ctx);
			return pending.promise;
		}
		if (calls === 1) throw new Error("Offline");
		return [];
	});
	try {
		const input = await openSearch(page);
		await page.user.type(input, "  ");
		assert.equal(calls, 0);
		await page.user.type(input, "empty");
		await page.screen.findByText("Message search is unavailable.");
		await page.user.click(page.screen.getByRole("button", { name: "Retry" }));
		await page.screen.findByText("No matching messages.");
		await page.user.clear(input);
		await page.user.type(input, "pending");
		const call = await started.promise;
		assert.equal(calls, 3);
		await page.user.clear(input);
		await untilAborted(call);
		assert.ok(document.activeElement === input);
		pending.resolve([hit(4, "Late result")]);
		await page.screen.findByText("Search messages in all sessions");
		assert.ok(page.screen.queryByText("Late result") === null);
		await page.user.keyboard("{Escape}");
		await waitFor(menuClosed);
		const reopened = await openSearch(page);
		assert.equal(reopened.value, "");
		await page.user.click(page.screen.getByRole("button", { name: "Close" }));
		await waitFor(menuClosed);
		assert.deepEqual(page.errors, []);
	} finally {
		pending.resolve([]);
		await page.close(context);
	}
});
