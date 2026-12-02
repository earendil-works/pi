// Hosting on the page, in a browser, on the test app (`test/plugins/test-app/`, `test-app-page.ts`): an all-workspace
// view is offered on a workspace of a kind installed later (applied while the server runs, no look on the page); a
// guest of an app's child never holds the app's workspace (no frame the page sends names it); an app's registry entry
// going away while it is addressed replaces the address live (a member gets the app's start, a guest present only in
// the opened workspace its own address, also from a cold link; a revoke denies); `HostedView` in the tabs host shows
// "Not available", naming nothing, for a target not let in, a view that never nests and a view not registered; closing
// a tab replaces the history entry; a target denied to the reader is denied in its Settings face as in its view (both
// deep links); on a phone a chip switch pushes and a swipe acts on the innermost grid only; sheets through the page
// host (the open sheets one entry: an inner close closes only it, Back both; a pick takes their entry; a reload and
// Forward never reopening one); person, group and thing targets render from `Locate`'s row (the things fixtures), a
// revoke turning them "Not available" live, a bare row giving a Manage ticks holder its Settings face and others
// nothing. Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, NotesKind, type ThingListRow, until } from "@earendil-works/p4/v1";
import { BROWSER_SKIP, type OpenedPage, PHONE } from "@earendil-works/p4/v1/testing";
import { ThingsStore } from "../contract.server.ts";
import { at, BY, locate, paging } from "./test-app-page.ts";

const NOT_AVAILABLE = `document.querySelector("[data-things-not-available]") !== null`;

/** Waits until `selector` matches. */
function shows(page: OpenedPage, selector: string): Promise<void> {
	return page.browser.wait(`document.querySelector(${JSON.stringify(selector)}) !== null`);
}

/** Waits until the page host decided the target is denied and shows "Not available". */
async function denied(page: OpenedPage): Promise<void> {
	await shows(page, `[data-frame="denied"] [data-things-not-available]`);
}

/** Runs `edit` on the server's user root, then applies it once the watcher marked it. */
async function applied(page: OpenedPage, edit: () => Promise<void>): Promise<void> {
	await edit();
	await until(page.server.plugins, ({ set, dirty }) => set || dirty.length > 0, context);
	const result = await page.server.apply(context);
	assert.equal(result.stopped, undefined);
}

/** A user plugin adding `test-app.other` to the test app's registry (its pane draws nothing of its own). */
const OTHER_ENTRY = `import { defineFacet, defineRegistry } from "@earendil-works/p4/v1";
const Workspaces = defineRegistry("test-app.workspaces", { version: 1 });
export default defineFacet((_host, self) => {
	self.contribute(Workspaces, [{ kind: "test-app.other", Pane: () => null }]);
});
`;

/** A user plugin installing a workspace kind no view names, its server facet only (no look on the page). */
const LATER_KIND = `import { defineFacet, defineWorkspace, obj } from "@earendil-works/p4/v1";
import { workspaceServer } from "@earendil-works/p4/v1/server";
const Later = defineWorkspace("later.kind", { leaf: false, makers: "people", input: obj({}) });
export default defineFacet((host) => {
	workspaceServer(host, Later, {});
});
`;

describe("all-workspace views", { skip: BROWSER_SKIP }, () => {
	it("are offered on a workspace of a kind installed later, whose look isn't on the page", async () => {
		await paging("anna", async (page, { A }) => {
			await applied(page, () => writeFile(join(page.server.userRoot, "later.server.ts"), LATER_KIND));
			const later = await page.server.host.root(
				async (ctx) =>
					(await ctx.get(ThingsStore, {})).makeWorkspace(
						{ kind: "later.kind", workspace: A, name: "Later", input: {}, by: BY },
						ctx,
					),
				context,
			);
			await page.open(`/w/${later}?view=test-app.wide`);
			await shows(page, `[data-frame="target"] [data-wide="${later}"]`);
		});
	});
});

describe("an app's opened workspace", { skip: BROWSER_SKIP }, () => {
	it("a guest of the child never holds the app's workspace: no frame the page sends names it", async () => {
		await paging("kim", async (page, { A, C }) => {
			// Every frame the page's links send, recorded from the document's start.
			await page.browser.call("Page.addScriptToEvaluateOnNewDocument", {
				source: `window.sent = []; const send = WebSocket.prototype.send;
WebSocket.prototype.send = function (data) {
	window.sent.push(typeof data === "string" ? data : new TextDecoder().decode(data));
	return send.call(this, data);
};`,
			});
			const sent = () => page.browser.evaluate<string[]>("window.sent");
			await page.open(`/w/${C}`);
			await at(page, `/w/${A}/${C}?view=test-app.app`);
			await shows(page, `[data-child-pane="${C}"]`);
			await page.browser.click(`[data-tab-go="t2"]`);
			await at(page, `/w/${A}/${C}/t2?view=test-app.app`);
			// A cold canonical link alike.
			await page.open(`/w/${A}/${C}?view=test-app.app`);
			await shows(page, `[data-child-pane="${C}"]`);
			const frames = await sent();
			assert.ok(
				frames.some((frame) => frame.includes(C)),
				"the page holds the child",
			);
			assert.deepEqual(
				frames.filter((frame) => frame.includes(A)),
				[],
			);
		});
	});

	it("its registry entry going away replaces the address live: the member the start, the guest its own address", async () => {
		const file = (page: OpenedPage) => join(page.server.userRoot, "other-entry.web.ts");
		await paging("lea", async (page, { A, O }) => {
			await applied(page, () => writeFile(file(page), OTHER_ENTRY));
			await page.open(`/w/${A}/${O}?view=test-app.app`);
			await shows(page, `[data-app="${O}"][data-open="${O}"]`);
			const before = (await page.browser.history()).urls.length;
			await applied(page, () => rm(file(page)));
			// The other workspace kind declares no view: its own address is its Settings face.
			await at(page, `/w/${O}/settings`);
			assert.equal((await page.browser.history()).urls.length, before, "in place");
			// A cold canonical link whose entry is already gone.
			await page.open(`/w/${A}/${O}?view=test-app.app`);
			await at(page, `/w/${O}/settings`);
		});
		await paging("anna", async (page, { A, O }) => {
			await applied(page, () => writeFile(file(page), OTHER_ENTRY));
			await page.open(`/w/${A}/${O}?view=test-app.app`);
			await shows(page, `[data-app="${A}"][data-open="${O}"]`);
			await applied(page, () => rm(file(page)));
			await at(page, `/w/${A}?view=test-app.app`);
			await shows(page, `[data-app="${A}"] [data-start]`);
		});
	});

	it("a guest taken out of the opened workspace is denied, live", async () => {
		await paging("kim", async (page, { A, C }) => {
			await page.open(`/w/${A}/${C}?view=test-app.app`);
			await shows(page, `[data-child-pane="${C}"]`);
			await page.server.host.root(
				async (ctx) =>
					(await ctx.get(ThingsStore, {})).removeParty(
						{ workspace: C, party: { kind: "person", person: "kim" } },
						ctx,
					),
				context,
			);
			await page.browser.wait(NOT_AVAILABLE);
		});
	});
});

describe("a target denied to the reader", { skip: BROWSER_SKIP }, () => {
	// Astra's round-1 probe.
	it("is denied in its Settings face as in its view: both deep links show Not available", async () => {
		await paging("kim", async (page, { secret }) => {
			for (const path of [`/w/${secret}`, `/w/${secret}/settings`]) {
				await page.open(path);
				await denied(page);
			}
		});
	});
});

describe("HostedView in the tabs host", { skip: BROWSER_SKIP }, () => {
	/** Opens tab `key` (`<workspace>~<view>`) in the tabs host on A. */
	async function tab(page: OpenedPage, A: string, key: string): Promise<void> {
		await page.browser.evaluate(`document.querySelector("[data-tab-target]").value = ""`);
		await page.browser.type("[data-tab-target]", key);
		await page.browser.click("[data-tab-open]");
		await at(page, `/w/${A}/${key}?view=test-app.tabs`);
	}

	it(`shows "Not available", naming nothing, for a target not let in, a view that never nests, one not registered`, async () => {
		await paging("anna", async (page, { A, C, secret }) => {
			await page.open(`/w/${A}?view=test-app.tabs`);
			await shows(page, "[data-tabs]");
			for (const key of [`${secret}~test-app.wide`, `${C}~test-app.solo`, `${C}~test-app.nope`]) {
				await tab(page, A, key);
				await shows(page, `[data-pane-body][data-pane="${key.split("~")[0]}"] [data-things-not-available]`);
				assert.equal(await page.browser.evaluate(`document.querySelector("[data-wide]") === null`), true, key);
			}
			assert.equal(await page.browser.evaluate(`document.body.textContent.includes("Secret")`), false);
			// The same view nests where it may.
			await tab(page, A, `${C}~test-app.wide`);
			await shows(page, `[data-wide="${C}"]`);
		});
	});

	it("closing a tab replaces its history entry: Back goes to the entry before it", async () => {
		await paging("anna", async (page, { A, C, O }) => {
			await page.open(`/w/${A}?view=test-app.tabs`);
			await shows(page, "[data-tabs]");
			await tab(page, A, `${C}~test-app.wide`);
			await shows(page, `[data-wide="${C}"]`);
			await tab(page, A, `${O}~test-app.wide`);
			await shows(page, `[data-wide="${O}"]`);
			const before = (await page.browser.history()).urls;
			await page.browser.click(`[data-pane-close="${O}"]`);
			await at(page, `/w/${A}/${C}~test-app.wide?view=test-app.tabs`);
			const after = (await page.browser.history()).urls;
			assert.equal(after.length, before.length);
			assert.equal(
				after.some((url) => url.includes(O)),
				false,
			);
			await page.browser.back();
			await at(page, `/w/${A}/${C}~test-app.wide?view=test-app.tabs`);
			await page.browser.back();
			await at(page, `/w/${A}?view=test-app.tabs`);
		});
	});

	it("on a phone: a chip switch pushes, and a swipe changes only the innermost grid", async () => {
		await paging(
			"anna",
			async (page, { A, C, O }) => {
				await page.open(`/w/${A}?view=test-app.tabs`);
				await shows(page, "[data-tabs]");
				await tab(page, A, `${O}~test-app.wide`);
				await tab(page, A, `${C}~test-app.items`);
				await shows(page, `[data-items] [data-pane-layout][data-form="chips"]`);
				const before = (await page.browser.history()).urls.length;
				await page.browser.click(`[data-items] [data-pane-chip="p2"] button[role="tab"]`);
				await at(page, `/w/${A}/${C}~test-app.items/p2?view=test-app.tabs`);
				assert.equal((await page.browser.history()).urls.length, before + 1, "a chip switch pushes");
				const body = await page.browser.box(`[data-items] [data-pane-body]`);
				const y = body.y + body.height / 2;
				// Rightwards: the previous pane, of the items' grid; the outer grid's previous tab would be the other one.
				await page.browser.swipe(body.x + 20, y, body.x + body.width - 20, y);
				await at(page, `/w/${A}/${C}~test-app.items/p1?view=test-app.tabs`);
				assert.equal(
					await page.browser.evaluate(`document.querySelector("[data-tabs]").dataset.focused`),
					C,
					"the outer tab stays",
				);
			},
			{ viewport: PHONE },
		);
	});
});

describe("sheets through the page host", { skip: BROWSER_SKIP }, () => {
	it("the open sheets are one entry: an inner close closes only it, Back both; a pick takes their entry; a reload or Forward never reopens one", async () => {
		await paging("anna", async (page, { A }) => {
			const base = `/w/${A}?view=test-app.sheets`;
			await page.open(base);
			await shows(page, "[data-sheets]");
			const length = (await page.browser.history()).urls.length;
			const open = async (id: string) => {
				await page.browser.click(`[data-sheet-open="${id}"]`);
				await shows(page, `[data-sheet="${id}"]`);
			};
			const gone = (id: string) => page.browser.wait(`document.querySelector('[data-sheet="${id}"]') === null`);
			await open("a");
			await open("b");
			assert.equal((await page.browser.history()).urls.length, length + 1, "one entry for both");
			await at(page, base);
			await page.browser.click("[data-sheet-close]");
			await gone("b");
			await shows(page, `[data-sheet="a"]`);
			assert.equal((await page.browser.history()).urls.length, length + 1, "the inner close moves nothing");
			await open("b");
			await page.browser.back();
			await gone("b");
			await gone("a");
			await open("a");
			await open("b");
			await page.browser.click("[data-sheet-pick]");
			await at(page, `/w/${A}/b?view=test-app.sheets`);
			const history = await page.browser.history();
			assert.deepEqual(
				history.urls.slice(-2).map((url) => new URL(url).pathname + new URL(url).search),
				[base, `/w/${A}/b?view=test-app.sheets`],
			);
			await page.browser.back();
			await at(page, base);
			assert.equal(await page.browser.evaluate(`document.querySelector("[data-sheet]") === null`), true);
			await open("a");
			await page.browser.reload();
			await shows(page, "[data-sheets]");
			await page.browser.wait(`(history.state?.sheet ?? undefined) === undefined`);
			assert.equal(await page.browser.evaluate(`document.querySelector("[data-sheet]") === null`), true);
			await page.browser.forward();
			await page.browser.wait(`(history.state?.sheet ?? undefined) === undefined`);
			assert.equal(await page.browser.evaluate(`document.querySelector("[data-sheet]") === null`), true);
		});
	});
});

describe("person, group and thing targets", { skip: BROWSER_SKIP }, () => {
	const party = (key: string, label: string) => ({
		key,
		label,
		unnamed: false,
		sort: label,
		from: { kind: "here" as const },
		hidden: false,
	});
	const row = (letIn: boolean, hidden = false): ThingListRow & { onlyHere: boolean } => ({
		thing: "t1",
		kind: NotesKind.name,
		implements: "",
		name: "Plans",
		sort: "plans",
		view: null,
		from: { kind: "here" },
		hidden,
		available: true,
		letIn,
		fixed: false,
		onlyHere: false,
	});

	it("a person and a group render from Locate's row, with their view written in; a revoke makes them unavailable live", async () => {
		await paging(
			"anna",
			async (page, { A }) => {
				await locate(
					page,
					A,
					{ person: "kim" },
					{
						kind: "ready",
						placement: "people",
						path: [],
						row: { party: { kind: "person", person: "kim" }, ...party("person:kim", "Kim") },
					},
				);
				await page.open(`/w/${A}/p/kim`);
				await at(page, `/w/${A}/p/kim?view=test-app.person`);
				await shows(page, `[data-person="kim"]`);
				await locate(page, A, { person: "kim" }, { kind: "denied" });
				await page.browser.wait(NOT_AVAILABLE);
				await locate(
					page,
					A,
					{ group: "g1" },
					{
						kind: "ready",
						placement: "people",
						path: [],
						row: { party: { kind: "group", group: "g1" }, ...party("group:g1", "Ops") },
					},
				);
				await page.open(`/w/${A}/g/g1`);
				await at(page, `/w/${A}/g/g1?view=test-app.group`);
				await shows(page, `[data-group="g1"]`);
				await locate(page, A, { group: "g1" }, { kind: "denied" });
				await page.browser.wait(NOT_AVAILABLE);
			},
			{ fixtures: true },
		);
	});

	it("a thing renders from Locate's row (hidden for a Hide holder too); a bare row gives only a Manage ticks holder its Settings", async () => {
		await paging(
			"anna",
			async (page, { A }) => {
				await locate(
					page,
					A,
					{ thing: "t1" },
					{ kind: "ready", placement: "hidden", path: [], row: row(true, true) },
				);
				await page.open(`/w/${A}/t/t1`);
				await at(page, `/w/${A}/t/t1?view=notes.notes`);
				await locate(page, A, { thing: "t1" }, { kind: "denied" });
				await page.browser.wait(NOT_AVAILABLE);
				await locate(page, A, { thing: "t1" }, { kind: "ready", placement: "here", path: [], row: row(false) });
				await page.open(`/w/${A}/t/t1`);
				await page.browser.wait(NOT_AVAILABLE);
				// The bare row's Settings face as a deep link: denied alike (Astra).
				await page.open(`/w/${A}/t/t1/settings`);
				await denied(page);
				await page.server.host.root(async (ctx) => {
					const party = { kind: "person", person: "anna" } as const;
					const tick = { workspace: A, thing: A, party, tick: "manageTicks", gives: true };
					await (await ctx.get(ThingsStore, {})).setTicks({ source: BY, ticks: [tick] }, ctx);
				}, context);
				await page.open(`/w/${A}/t/t1`);
				await at(page, `/w/${A}/t/t1/settings`);
				await shows(page, `[data-frame="target"]`);
			},
			{ fixtures: true },
		);
	});
});
