// Hosting on the page, in a browser, on the test app (`test/plugins/test-app/`, `test-app-page.ts`): an all-workspace
// view is offered on a workspace of a kind installed later (applied while the server runs, no look on the page), and
// one with `kinds` only on those kinds; a guest whose path runs through inert ancestors never holds them (no frame the
// page sends names them); an app installed and removed while it draws re-decides the address live, in place; a guest
// taken out of the focus is denied, live; a target denied to the reader is denied in its Settings face as in its view
// (both deep links); `HostedView` in the tabs host never applies an app (a tab on a place opening with an app shows its
// view) and shows "Not available", naming nothing, for a target not let in, a view that never nests and a view not
// registered; closing a tab goes back onto the entry under it; on a phone a chip switch pushes and a swipe acts on the
// innermost grid only; sheets through the page host (the open sheets one entry: an inner close closes only it, Back
// both; a pick takes their entry; a reload and Forward never reopening one); person, group and thing targets render
// from `Locate`'s row (the World), a revoke while shown taking the page up to their place, a bare row giving a Manage
// ticks holder its Settings face and others nothing. Skipped without `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`.
// roam-test: service worker (a hosted view across a live update)

import assert from "node:assert/strict";
import { rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { BROWSER_SKIP, ids, type OpenedPage, PHONE, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { at, pathTo } from "../../../test/page-tools.ts";
import { pluginFile } from "../../../test/support.ts";
import { paging, personOf } from "../../../test/test-app-page.ts";
import { BY } from "../../../test/things/kind-server.ts";

const NOT_AVAILABLE = `document.querySelector("[data-things-not-available]") !== null`;

/** Waits until `selector` matches. */
function shows(page: OpenedPage, selector: string): Promise<void> {
	return page.browser.wait(`document.querySelector(${JSON.stringify(selector)}) !== null`);
}

/** Waits until the page host decided the target is denied and shows "Not available". */
async function denied(page: OpenedPage): Promise<void> {
	await shows(page, `[data-frame="unavailable"] [data-things-not-available]`);
}

/** Runs `edit` on the server's user root, then applies it once the watcher marked it. */
async function applied(page: OpenedPage, edit: () => Promise<void>): Promise<void> {
	await edit();
	await until(page.server.plugins, ({ set, dirty }) => set || dirty.length > 0, context);
	const result = await page.server.apply(context);
	assert.equal(result.stopped, undefined);
}

/** A user plugin's app (it draws a marker of its own), which the case's O opens with. */
const OTHER_APP = `import {
	defineFacet,
} from "@earendil-works/pi-roam/v1";
import {
	appView,
} from "@earendil-works/pi-roam/v1/web";
import { createElement } from "react";
export default defineFacet((_host, self) => {
	appView(self, {
		id: "later.app",
		title: { namespace: "test-app", key: "other", params: [] },
		icon: () => null,
		component: () => createElement("p", { "data-later-app": "" }),
	});
});
`;

/** A user plugin installing a workspace kind no view names, its server facet only (no look on the page). */
const LATER_KIND = `import {
	defineFacet,
	plugin,
	obj,
} from "@earendil-works/pi-roam/v1";
import {
	workspaceServer,
} from "@earendil-works/pi-roam/v1/server";

const laterPlugin = plugin("later");
const Later = laterPlugin.workspace("kind", { leaf: false, make: { atLeast: "editor", for: "people" }, input: obj({}) });
export default defineFacet((host) => {
	workspaceServer(host, Later, {});
});
`;

describe("all-workspace views", { skip: BROWSER_SKIP }, () => {
	it("are offered on a workspace of a kind installed later, whose look isn't on the page", async () => {
		await paging("anna", async (page, { pi, A }) => {
			await applied(page, async () =>
				writeFile(await pluginFile(page.server.userRoot, "later", "server.ts"), LATER_KIND),
			);
			const later = await page.server.host.root(
				async (ctx) =>
					(await thingsStore(page.server.host, ctx)).makeWorkspace(
						{ kind: ids.kind("later.kind"), workspace: ids.workspace(A), name: "Later", input: {}, by: BY },
						ctx,
					),
				context,
			);
			await page.open(pathTo([pi, A, later], "?view=roam-test-app.wide"));
			await shows(page, `[data-frame="target"] [data-wide="${later}"]`);
		});
	});

	it("with `kinds`, are offered on those workspace kinds only, after the kind's own views", async () => {
		await paging("anna", async (page, { pi, A, C, O }) => {
			await page.open(pathTo([pi, A, C], "?view=roam-test-app.kids"));
			await shows(page, `[data-kids="${C}"]`);
			// Not offered on another kind: the order picks there (no own view: the first offered on every kind).
			await page.open(pathTo([pi, A, O], "?view=roam-test-app.kids"));
			await at(page, pathTo([pi, A, O], "?view=roam-test-app.wide"));
		});
	});
});

describe("apps on the page", { skip: BROWSER_SKIP }, () => {
	it("a guest whose path runs through inert ancestors never holds them: no frame the page sends names them", async () => {
		await paging("kim", async (page, { pi, A, C }) => {
			// Every frame the page's links send, recorded from the document's start.
			await page.browser.call("Page.addScriptToEvaluateOnNewDocument", {
				source: `window.sent = []; const send = WebSocket.prototype.send;
WebSocket.prototype.send = function (data) {
	window.sent.push(typeof data === "string" ? data : new TextDecoder().decode(data));
	return send.call(this, data);
};`,
			});
			const sent = () => page.browser.evaluate<string[]>("window.sent");
			await page.open(pathTo([pi, A, C]));
			await at(page, pathTo([pi, A, C], "?app=roam-test-app.app"));
			await shows(page, `[data-app][data-root="${A}"] [data-items="${C}"]`);
			await page.browser.click(`[data-tab-go="t2"]`);
			await at(page, pathTo([pi, A, C], "/-/t2?app=roam-test-app.app"));
			const frames = await sent();
			assert.ok(
				frames.some((frame) => frame.includes(C)),
				"the page holds the focus",
			);
			assert.deepEqual(
				frames.filter((frame) => frame.includes(A) || frame.includes(pi)),
				[],
			);
		});
	});

	it("an app installed and removed while it draws re-decides the address live, in place", async () => {
		const file = (page: OpenedPage) => pluginFile(page.server.userRoot, "other-app", "web.ts");
		await paging("lea", async (page, { pi, A, O }, writes) => {
			// O opens with an app no plugin registers yet: passed over, A's app draws.
			await writes.store((store, ctx) =>
				store.setOpensWith(
					{ workspace: ids.workspace(O), opensWith: { kind: "app", app: ids.view("later.app") } },
					ctx,
				),
			);
			await page.open(pathTo([pi, A, O]));
			await at(page, pathTo([pi, A, O], "?app=roam-test-app.app"));
			await applied(page, async () => writeFile(await file(page), OTHER_APP));
			// O's own app is registered now: the deepest Opens with, for an address naming none.
			await page.open(pathTo([pi, A, O]));
			await at(page, pathTo([pi, A, O], "?app=later.app"));
			await shows(page, "[data-later-app]");
			const before = (await page.browser.history()).urls.length;
			await applied(page, () => rm(join(page.server.userRoot, "other-app"), { recursive: true }));
			// Its `?app=` and O's Opens with name no app now: passed over, A's app draws, written in place.
			await at(page, pathTo([pi, A, O], "?app=roam-test-app.app"));
			assert.equal((await page.browser.history()).urls.length, before, "in place");
		});
	});

	it("a guest taken out of the focus is denied, live", async () => {
		await paging("kim", async (page, tree, writes) => {
			const { pi, A, C } = tree;
			await page.open(pathTo([pi, A, C], "?app=roam-test-app.app"));
			await shows(page, `[data-items="${C}"]`);
			await writes.role(personOf(tree, "kim"), undefined, { workspace: C });
			await page.browser.wait(NOT_AVAILABLE);
		});
	});
});

describe("a target denied to the reader", { skip: BROWSER_SKIP }, () => {
	// Astra's round-1 probe.
	it("is denied in its Settings face as in its view: both deep links show Not available", async () => {
		await paging("kim", async (page, { pi, secret }) => {
			for (const path of [pathTo([pi, secret]), pathTo([pi, secret], "/settings")]) {
				await page.open(path);
				await denied(page);
			}
		});
	});
});

describe("HostedView in the tabs host", { skip: BROWSER_SKIP }, () => {
	/** Opens tab `key` (`<workspace>~<view>`) in the tabs host at `path` (A's). */
	async function tab(page: OpenedPage, path: readonly string[], key: string): Promise<void> {
		await page.browser.evaluate(`document.querySelector("[data-tab-target]").value = ""`);
		await page.browser.type("[data-tab-target]", key);
		await page.browser.click("[data-tab-open]");
		await at(page, pathTo(path, `/-/${key}?view=roam-test-app.tabs`));
	}

	it(`shows "Not available", naming nothing, for a target not let in, a view that never nests, one not registered`, async () => {
		await paging("anna", async (page, { pi, A, C, secret }) => {
			const tabsAt = [pi, A];
			await page.open(pathTo(tabsAt, "?view=roam-test-app.tabs"));
			await shows(page, "[data-tabs]");
			for (const key of [`${secret}~roam-test-app.wide`, `${C}~roam-test-app.solo`, `${C}~test-app.nope`]) {
				await tab(page, tabsAt, key);
				await shows(page, `[data-pane-body][data-pane="${key.split("~")[0]}"] [data-things-not-available]`);
				assert.equal(await page.browser.evaluate(`document.querySelector("[data-wide]") === null`), true, key);
			}
			assert.equal(await page.browser.evaluate(`document.body.textContent.includes("Secret")`), false);
			// The same view nests where it may; a tab on a place opening with an app shows its view, no app.
			await tab(page, tabsAt, `${C}~roam-test-app.wide`);
			await shows(page, `[data-wide="${C}"]`);
			await tab(page, tabsAt, `${A}~roam-test-app.wide`);
			await shows(page, `[data-wide="${A}"]`);
			assert.equal(await page.browser.evaluate(`document.querySelector("[data-app]") === null`), true);
		});
	});

	it("closing a tab goes back onto the entry under it, which shows the rest: Back goes to the one before", async () => {
		await paging("anna", async (page, { pi, A, C, O }) => {
			const tabsAt = [pi, A];
			await page.open(pathTo(tabsAt, "?view=roam-test-app.tabs"));
			await shows(page, "[data-tabs]");
			await tab(page, tabsAt, `${C}~roam-test-app.wide`);
			await shows(page, `[data-wide="${C}"]`);
			await tab(page, tabsAt, `${O}~roam-test-app.wide`);
			await shows(page, `[data-wide="${O}"]`);
			const before = (await page.browser.history()).index;
			await page.browser.click(`[data-pane-close="${O}"]`);
			// The entry under O's shows C's tab alone: the close is a step back onto it, no new entry.
			await at(page, pathTo(tabsAt, `/-/${C}~roam-test-app.wide?view=roam-test-app.tabs`));
			assert.equal((await page.browser.history()).index, before - 1);
			await page.browser.back();
			await at(page, pathTo(tabsAt, "?view=roam-test-app.tabs"));
		});
	});

	it("on a phone: a chip switch pushes, and a swipe changes only the innermost grid", async () => {
		await paging(
			"anna",
			async (page, { pi, A, C, O }) => {
				const tabsAt = [pi, A];
				await page.open(pathTo(tabsAt, "?view=roam-test-app.tabs"));
				await shows(page, "[data-tabs]");
				await tab(page, tabsAt, `${O}~roam-test-app.wide`);
				await tab(page, tabsAt, `${C}~roam-test-app.items`);
				await shows(page, `[data-items] [data-pane-layout][data-form="chips"]`);
				const before = (await page.browser.history()).urls.length;
				await page.browser.click(`[data-items] [data-pane-chip="p2"] button[role="tab"]`);
				await at(page, pathTo(tabsAt, `/-/${C}~roam-test-app.items/p2?view=roam-test-app.tabs`));
				assert.equal((await page.browser.history()).urls.length, before + 1, "a chip switch pushes");
				const body = await page.browser.box(`[data-items] [data-pane-body]`);
				const y = body.y + body.height / 2;
				// Rightwards: the previous pane, of the items' grid; the outer grid's previous tab would be the other one.
				await page.browser.swipe(body.x + 20, y, body.x + body.width - 20, y);
				await at(page, pathTo(tabsAt, `/-/${C}~roam-test-app.items/p1?view=roam-test-app.tabs`));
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
		await paging("anna", async (page, { pi, A }) => {
			const base = pathTo([pi, A], "?view=roam-test-app.sheets");
			const picked = pathTo([pi, A], "/-/b?view=roam-test-app.sheets");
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
			await at(page, picked);
			const history = await page.browser.history();
			assert.deepEqual(
				history.urls.slice(-2).map((url) => new URL(url).pathname + new URL(url).search),
				[base, picked],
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
	it("a person and a group render from Locate's row, with their view written in; their row unset, the page goes up", async () => {
		await paging("anna", async (page, { pi, A }, writes) => {
			const pat = await writes.person("Pat");
			// A's kind roots the test app: `?view=` asks for no app; one not registered is the order's.
			await page.open(pathTo([pi, A], `/p/${pat}?view=gone.view`));
			await at(page, pathTo([pi, A], `/p/${pat}?view=pi.things.person`));
			await shows(page, `[data-things-person="${pat}"]`);
			// Gone while shown: the page goes up to the place it was shown at, in the app A opens with.
			await writes.role({ kind: "person", person: ids.person(pat) }, undefined, { workspace: ids.workspace(A) });
			await at(page, pathTo([pi, A], "?app=roam-test-app.app"));
			const ops = await writes.group("Ops");
			await page.open(pathTo([pi, A], `/g/${ops}?view=gone.view`));
			await at(page, pathTo([pi, A], `/g/${ops}?view=pi.things.group`));
			await shows(page, `[data-things-group="${ops}"]`);
			await writes.role({ kind: "group", group: ids.group(ops) }, undefined, { workspace: ids.workspace(A) });
			await at(page, pathTo([pi, A], "?app=roam-test-app.app"));
		});
	});

	it("a thing renders from Locate's row (hidden for a Hide holder too); a bare row opens its Settings; neither: denied", async () => {
		await paging("anna", async (page, tree, writes) => {
			const { A, pi } = tree;
			const anna = personOf(tree, "anna");
			// Plans of Pi, hidden in A, where Anna (an Editor) holds Hide: located `hidden`, let in as if it were shown.
			const plans = await writes.thing("Plans", { kind: DocumentKind.name, workspace: pi });
			await writes.hide({ kind: "thing", thing: ids.thing(plans) });
			await page.open(pathTo([pi, A], `/t/${plans}?view=gone.view`));
			await at(page, pathTo([pi, A], `/t/${plans}?view=pi.markdown-documents.document`));
			// A Participant: no Hide; the hidden row is gone, and with it the thing, live: the page goes up to A.
			await writes.role(anna, "participant", { workspace: ids.workspace(A) });
			await at(page, pathTo([pi, A], "?app=roam-test-app.app"));
			// A thing of A Anna isn't let in on (her own None row on it), which she may not move: denied, its Settings
			// face as a deep link alike (Astra).
			const ledger = await writes.thing("Ledger", { kind: DocumentKind.name });
			await writes.role(anna, "none", { workspace: ids.workspace(A), thing: ids.thing(ledger) });
			await page.open(pathTo([pi, A], `/t/${ledger}?view=pi.markdown-documents.document`));
			await page.browser.wait(NOT_AVAILABLE);
			await page.open(pathTo([pi, A], `/t/${ledger}/settings`));
			await denied(page);
			// An Editor again: Move gives her its bare row, which opens its Settings.
			await writes.role(anna, "editor", { workspace: ids.workspace(A) });
			await page.open(pathTo([pi, A], `/t/${ledger}?view=pi.markdown-documents.document`));
			await at(page, pathTo([pi, A], `/t/${ledger}/settings`));
			await shows(page, `[data-frame="target"]`);
		});
	});
});
