// The rail query's lifetime and result addresses against the normal page host.

import assert from "node:assert/strict";
import { it } from "node:test";
import { allow, constant, BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { type SearchHit, type SearchQuery, SessionSearch } from "@earendil-works/p4/v1/search";
import { ids } from "@earendil-works/p4/v1/testing";
import { waitFor } from "@testing-library/dom";
import { at, codingStandIns, LOOSE, P3, PI } from "../../../test/coding-stand-ins.tsx";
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
			const field = await page.screen.findByRole("searchbox", { name: "Search messages" });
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
		const field = await page.screen.findByRole("searchbox", { name: "Search messages" });
		await page.user.type(field, "empty");
		await page.screen.findByText("Message search is unavailable.");
		await page.user.click(page.screen.getByRole("button", { name: "Retry" }));
		await page.screen.findByText("No matching messages.");
		assert.ok(page.screen.getByText("Older messages may be missing."));
		await page.user.clear(field);
		await page.user.type(field, "pending");
		await waitFor(() => assert.equal(calls, 3));
		await page.user.click(page.screen.getByRole("button", { name: "Clear search" }));
		assert.ok(document.activeElement === field);
		pending.resolve([hit(4, "Late result")]);
		await afterReply(pending.promise);
		assert.ok(page.screen.queryByText("Late result") === null);
		assert.ok(page.screen.queryByText("Older messages may be missing.") === null);
		assert.ok(page.screen.getByRole("button", { name: "New" }));
		await page.user.type(field, "clear with Escape");
		await page.user.keyboard("{Escape}");
		assert.ok(field instanceof HTMLInputElement);
		assert.equal(field.value, "");
		assert.deepEqual(page.errors, []);
	} finally {
		await page.close(context);
	}
});
