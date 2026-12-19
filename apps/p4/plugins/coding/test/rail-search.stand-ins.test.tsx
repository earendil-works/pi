// The unified query's lifetime and result addresses against the normal page host.

import assert from "node:assert/strict";
import { it } from "node:test";
import { allow, constant, BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { type SearchHit, type SearchQuery, SessionSearch } from "@earendil-works/p4/v1/search";
import { ids } from "@earendil-works/p4/v1/testing";
import { pageStandIns } from "@earendil-works/p4/v1/testing/page";
import { componentOf } from "@earendil-works/p4/v1/web";
import { CommandMenuButton } from "@earendil-works/p4/v1/web/commands";
import { waitFor } from "@testing-library/dom";
import { at, codingStandIns, DEPLOY_FIX, LOOSE, P3, PI, sessionModels } from "../../../test/coding-stand-ins.tsx";
import { menuClosed, menuRows, openMenu, pickRow, piKeysStandIn } from "../../../test/command-menu-rows.ts";
import { onPlatform } from "../../../test/platform.ts";
import { Project } from "../contract.ts";
import { SearchSection } from "../rail-search.tsx";

onPlatform("Win32");

const PLACE = {
	title: "Synthetic title",
	path: [{ workspace: P3, kind: Project.name, name: "Synthetic project" }],
	placement: { kind: "live" },
} as const;
const CONVERSATION = ids.conversation("37");

function hit(entry: number, snippet: string): SearchHit {
	return {
		session: LOOSE,
		conversation: CONVERSATION,
		entry: ids.entry(entry),
		role: "user",
		messageAt: ids.epochMs(0),
		snippet,
		place: { ...PLACE, path: [...PLACE.path] },
	};
}

function standIn(search: (query: SearchQuery) => Promise<SearchHit[]>) {
	return codingStandIns(
		{
			address: at([PI, LOOSE]),
			builtIns: ["commands", "sessions"],
			serve: [
				piKeysStandIn(),
				sessionModels(),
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
}

/** Let a released server reply reach the page and React finish the render it could trigger. */
async function afterReply(reply: Promise<unknown>) {
	await reply.catch(() => undefined);
	await new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())));
}

async function field() {
	return waitFor(() => {
		const input = document.querySelector<HTMLInputElement>("[data-command-menu] input");
		assert.ok(input && input === document.activeElement);
		return input;
	});
}

type Page = Awaited<ReturnType<typeof standIn>>;

async function openSearch(page: Page) {
	await page.user.click(await page.screen.findByRole("button", { name: "Search Pi" }));
	await pickRow(page, "Search messages…");
	await page.screen.findByText("Search messages in all sessions");
	return field();
}

it("places the menu button even when no plugin serves the menu opener", async () => {
	const page = await pageStandIns(
		{ components: [componentOf(CommandMenuButton, () => <span>Custom search</span>)] },
		context,
	);
	try {
		page.render(<SearchSection />);
		await page.screen.findByText("Custom search");
		assert.deepEqual(page.errors, []);
	} finally {
		await page.close(context);
	}
});

it("offers the same commands from the rail and keyboard and opens a session in another project without searching messages", async () => {
	const calls: SearchQuery[] = [];
	const page = await standIn(async (request) => {
		calls.push(request);
		return [];
	});
	try {
		await page.screen.findByRole("button", { name: "Search Pi" });
		await openMenu(page, "Search messages…");
		const commands = menuRows();
		await page.user.keyboard("{Escape}");
		await waitFor(menuClosed);
		await page.user.click(page.screen.getByRole("button", { name: "Search Pi" }));
		const input = await field();
		assert.deepEqual(menuRows(), commands);
		assert.ok(document.querySelector("[data-coding-search]") === null);
		await page.user.type(input, "deploy");
		await waitFor(() => assert.ok(menuRows().includes("Deploy fix")));
		assert.equal(menuRows().at(-1), "Search messages for “deploy”");
		assert.ok(document.querySelector("[data-command-group], [data-command-more]") === null);
		const session = document.querySelector('[data-command-row="Deploy fix"]');
		assert.ok(session?.textContent?.includes("p3"));
		assert.ok(session?.querySelector("time") === null, "session titles omit timestamps");
		await pickRow(page, "Deploy fix");
		await waitFor(() => assert.equal(page.history.url.split("?")[0], at([PI, P3, DEPLOY_FIX]).split("?")[0]));
		assert.deepEqual(calls, []);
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
		await waitFor(() => assert.equal(menuRows()[0], "Deploy fix"));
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
		const excerpt = document.querySelector("[data-coding-search-excerpt]");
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
		const delayed = Promise.withResolvers<SearchHit[]>();
		const calls: SearchQuery[] = [];
		const page = await standIn(async (query) => {
			calls.push(query);
			return query.query === "older"
				? delayed.promise
				: [hit(80, "Same text <strong>here</strong>"), hit(20, "Same text <strong>here</strong>")];
		});
		try {
			const field = await openSearch(page);
			assert.deepEqual(calls, [], "blank input never asks");
			await page.user.type(field, "  older  ");
			await page.screen.findByText("Searching…");
			await waitFor(() => assert.deepEqual(calls, [{ query: "older", limit: 36 }]));
			await page.user.clear(field);
			await page.user.type(field, "newer");
			await page.screen.findByText("2 results shown");
			assert.deepEqual(calls.at(-1), { query: "newer", limit: 36 });
			if (outcome === "success") delayed.resolve([hit(1, "Expired result")]);
			else delayed.reject(new Error("Expired error"));
			await afterReply(delayed.promise);
			assert.equal(page.screen.getAllByText("Same text <strong>here</strong>").length, 2);
			assert.ok(page.screen.queryByText("Expired result") === null);
			assert.ok(page.screen.queryByText("Message search is unavailable.") === null);
			if (outcome === "success") {
				const results = Array.from(document.querySelectorAll<HTMLElement>("[data-coding-search-hit]"));
				assert.deepEqual(
					results.map((link) => link.getAttribute("href")),
					[
						`/at/w/${LOOSE}/-/~c/37/~entry/80?app=pi.coding.app`,
						`/at/w/${LOOSE}/-/~c/37/~entry/20?app=pi.coding.app`,
					],
				);
				for (const result of results) {
					assert.equal(
						result.querySelector("[data-coding-search-title]")?.textContent,
						"Synthetic title · Synthetic project",
					);
				}
				assert.ok(
					results.every((link) => !link.querySelector("time")),
					"no time for an undated message",
				);
				await page.user.click(results[1]!);
				await waitFor(() => assert.ok(page.history.url.endsWith("/-/~c/37/~entry/20?app=pi.coding.app")));
			}
			assert.deepEqual(page.errors, []);
		} finally {
			await page.close(context);
		}
	});
}

it("announces unavailable and empty separately, retries, and clears an in-flight query", async () => {
	const pending = Promise.withResolvers<SearchHit[]>();
	let calls = 0;
	const page = await standIn(async ({ query }) => {
		calls++;
		if (query === "pending") return pending.promise;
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
		await waitFor(() => assert.equal(calls, 3));
		await page.user.clear(input);
		assert.ok(document.activeElement === input);
		pending.resolve([hit(4, "Late result")]);
		await afterReply(pending.promise);
		assert.ok(page.screen.queryByText("Late result") === null);
		await page.user.keyboard("{Escape}");
		await waitFor(menuClosed);
		const reopened = await openSearch(page);
		assert.equal(reopened.value, "");
		await page.user.click(page.screen.getByRole("button", { name: "Close" }));
		await waitFor(menuClosed);
		assert.deepEqual(page.errors, []);
	} finally {
		await page.close(context);
	}
});
