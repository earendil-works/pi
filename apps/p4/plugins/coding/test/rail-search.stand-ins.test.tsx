// The rail query's lifetime and result addresses against the normal page host.

import assert from "node:assert/strict";
import { it } from "node:test";
import { allow, constant, BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { type SearchHit, type SearchQuery, SessionSearch } from "@earendil-works/p4/v1/search";
import { ids } from "@earendil-works/p4/v1/testing";
import { waitFor, within } from "@testing-library/dom";
import { at, codingStandIns, DEPLOY_FIX, LOOSE, P3, PI } from "../../../test/coding-stand-ins.tsx";
import { Project } from "../contract.ts";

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
			address: at([PI]),
			serve: [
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

async function openSearch(page: Awaited<ReturnType<typeof standIn>>) {
	// Wait until the root's actions have loaded.
	await page.screen.findByRole("button", { name: "New" });
	await page.user.click(await page.screen.findByRole("button", { name: "Search sessions" }));
	return page.screen.findByRole("searchbox", { name: "Search sessions" });
}

it("keeps New available until a query replaces the list, and restores it on clear", async () => {
	const page = await standIn(async () => []);
	try {
		const field = await openSearch(page);
		await page.user.type(field, "deploy");
		await page.screen.findByRole("link", { name: "Deploy fix" });
		assert.ok(page.screen.queryByRole("button", { name: "New" }) === null);
		assert.ok(page.screen.queryByRole("button", { name: "More to make" }) === null);
		await page.user.clear(field);
		await page.user.click(page.screen.getByRole("button", { name: "More to make" }));
		await page.screen.findByRole("menuitem", { name: "New Thing…" });
		await page.user.keyboard("{Escape}");
		await waitFor(() => assert.ok(document.querySelector("[data-coding-new-menu]") === null));
		assert.ok(page.screen.queryByRole("searchbox") === null, "using the menu dismisses a blank search");
		await openSearch(page);
		await page.user.click(page.screen.getByRole("button", { name: "New" }));
		await waitFor(() => assert.ok(page.history.url.includes(`/-/~new/${PI}?`)));
		assert.deepEqual(page.errors, []);
	} finally {
		await page.close(context);
	}
});

it("puts title matches before message matches and opens a title at the session", async () => {
	const page = await standIn(async ({ query }) => (query === "deploy" ? [hit(80, "Deploy the fix")] : []));
	try {
		const field = await openSearch(page);
		await page.user.type(field, "deploy");
		await page.screen.findByRole("link", { name: "Deploy fix" });
		await page.screen.findByRole("link", { name: /Synthetic title/ });
		await page.screen.findByRole("list", { name: "Sessions" });
		const results = within(page.screen.getByText("1 result").parentElement!);
		assert.ok(results.getByText("Messages"));
		await page.user.click(document.querySelector<HTMLElement>("[data-coding-app] > main")!);
		assert.ok(page.screen.getByRole("searchbox") === field);
		assert.ok(field instanceof HTMLInputElement && field.value === "deploy");
		assert.ok(results.getByText("1 result"));
		assert.ok(page.screen.queryByText("Sessions") === null);
		assert.deepEqual(
			[...document.querySelectorAll("[data-coding-session-match], [data-coding-search-hit]")].map((link) =>
				link.hasAttribute("data-coding-session-match"),
			),
			[true, false],
		);
		await page.user.clear(field);
		await page.user.type(field, "fix");
		const session = await page.screen.findByRole("link", { name: "Deploy fix" });
		await waitFor(() => assert.ok(results.queryByText("Messages") === null));
		assert.ok(results.queryByText("No results found") === null);
		assert.ok(page.screen.queryByRole("link", { name: /Synthetic title/ }) === null);
		await page.user.click(session);
		await waitFor(() => assert.equal(page.history.url.split("?")[0], at([PI, P3, DEPLOY_FIX]).split("?")[0]));
		assert.deepEqual(page.errors, []);
	} finally {
		await page.close(context);
	}
});

it("bolds whole query words and phrases while rendering the snippet as text", async () => {
	const snippet = "Foo then bar. Foo-bar, CAFÉ, and Cafe\u0301, with no cafeteria. <b>literal</b>.";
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
			const status = await page.screen.findByText("Searching…");
			await waitFor(() => assert.deepEqual(calls, [{ query: "older", limit: 36 }]));
			await page.user.clear(field);
			await page.user.type(field, "newer");
			assert.ok((await page.screen.findByText("2 results shown")) === status, "the live region stays mounted");
			assert.deepEqual(calls.at(-1), { query: "newer", limit: 36 });
			if (outcome === "success") delayed.resolve([hit(1, "Expired result")]);
			else delayed.reject(new Error("Expired error"));
			await afterReply(delayed.promise);
			assert.equal(page.screen.getAllByText("Same text <strong>here</strong>").length, 2);
			assert.ok(page.screen.queryByText("Expired result") === null);
			assert.ok(page.screen.queryByText("Message search is unavailable.") === null);
			if (outcome === "success") {
				const results = page.screen.getAllByRole("link", { name: /Synthetic title/ });
				assert.deepEqual(
					results.map((link) => link.getAttribute("href")),
					[
						`/at/w/${LOOSE}/-/~c/37/~entry/80?app=pi.coding.app`,
						`/at/w/${LOOSE}/-/~c/37/~entry/20?app=pi.coding.app`,
					],
				);
				assert.equal(page.screen.getAllByText("Synthetic project").length, 2);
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
		const blank = await openSearch(page);
		const browse = document.querySelector<HTMLElement>("[data-coding-browse]");
		assert.ok(browse && !browse.hidden, "opening a blank search keeps the list visible");
		assert.ok(page.screen.getByRole("button", { name: "New" }));
		await page.user.type(blank, "  ");
		assert.ok(!browse.hidden, "whitespace keeps the list visible");
		assert.ok(page.screen.getByRole("button", { name: "New" }));
		assert.equal(calls, 0);
		await page.user.click(document.querySelector<HTMLElement>("[data-coding-app] > main")!);
		assert.ok(page.screen.queryByRole("searchbox") === null, "a click outside closes blank search");
		assert.ok(page.screen.getByRole("button", { name: "New" }));
		const field = await openSearch(page);
		await page.user.type(field, "empty");
		await page.screen.findByText("Message search is unavailable.");
		assert.ok(browse.hidden, "a query replaces the list");
		assert.ok(page.screen.queryByRole("button", { name: "New" }) === null);
		await page.user.click(page.screen.getByRole("button", { name: "Retry" }));
		const empty = await page.screen.findByText("No results found");
		assert.ok(within(empty.parentElement!).queryByText("Messages") === null);
		await page.user.clear(field);
		await page.user.type(field, "pending");
		await waitFor(() => assert.equal(calls, 3));
		await page.user.clear(field);
		assert.ok(document.activeElement === field);
		pending.resolve([hit(4, "Late result")]);
		await afterReply(pending.promise);
		assert.ok(page.screen.queryByText("Late result") === null);
		assert.ok(!browse.hidden, "clearing the field restores the list in place");
		await page.user.type(field, "close with Escape");
		await page.user.keyboard("{Escape}");
		assert.ok(page.screen.queryByRole("searchbox") === null);
		assert.ok(document.activeElement === page.screen.getByRole("button", { name: "Search sessions" }));
		const reopened = await openSearch(page);
		assert.ok(reopened instanceof HTMLInputElement);
		assert.equal(reopened.value, "");
		assert.ok(document.activeElement === reopened);
		await page.user.type(reopened, "close with the button");
		await page.user.click(page.screen.getByRole("button", { name: "Close search" }));
		assert.ok(page.screen.queryByRole("searchbox") === null);
		assert.ok(!browse.hidden);
		assert.ok(page.screen.getByRole("button", { name: "New" }));
		assert.ok(document.activeElement === page.screen.getByRole("button", { name: "Search sessions" }));
		assert.deepEqual(page.errors, []);
	} finally {
		await page.close(context);
	}
});
