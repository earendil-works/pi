// The page's view host and leaving for a workspace (`view-host.ts`), in a browser on the test app
// (`test/plugins/test-app/`, its opening probe): `openTarget` of a workspace on the shown path navigates at once, a
// prefix of the path; one off the path navigates once `Locate` answered, with its full path; inside an app it names the
// app the move goes to (`appOfLink`, the one rule of moves and links: the app a workspace's own Opens with names, else
// the app drawing the page, also one the switcher named), a view asked named only where the move leaves the app;
// outside no choice is written and the page host resolves it in place; a newer call drops a pending one (one of the
// same target joins it: one `Locate`), and so do Back (its late answer moves nothing), Back from a sheet over the same screen that asked it, and any
// first departure from its entry, even when the page comes back to it; a denied target shows "Not available" in place,
// with no history move, until the next move to another screen, and Back or Forward to its entry shows the page again;
// `useOpenWorkspace` keeps no app, and a workspace denied or gone shows "Not available" in place. Skipped without
// `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP, ids, type OpenedPage } from "@earendil-works/p4/v1/testing";
import {
	at,
	gatedFrames,
	gateFrames,
	heldFrames,
	historyMoves,
	pathTo,
	recordFrames,
	recordHistory,
	releaseFrames,
	sentFrames,
} from "../../../test/page-tools.ts";
import { paging } from "../../../test/test-app-page.ts";
import { eventually } from "../../../test/until.ts";

const HAS_APP = `document.querySelector("[data-app]") !== null`;

const NOT_AVAILABLE = `document.querySelector("[data-things-not-available]") !== null`;

/** Types `id` into the opening probe and presses `button` (`open-target`, `open-view` or `go-to`). */
async function opening(page: OpenedPage, button: "open-target" | "open-view" | "go-to", id: string): Promise<void> {
	await page.browser.evaluate(`document.querySelector("[data-open-id]").value = ""`);
	await page.browser.type("[data-open-id]", id);
	await page.browser.click(`[data-${button}]`);
}

describe("the page's view host", { skip: BROWSER_SKIP }, () => {
	it("opens a workspace on the shown path at once, keeping the app", async () => {
		await paging("anna", async (page, { pi, A, C }) => {
			await page.open(pathTo([pi, A, C], "?app=p4-test-app.app"));
			await page.browser.wait(`document.querySelector("[data-app]") !== null`);
			await recordHistory(page);
			await page.browser.reload();
			await page.browser.wait(`document.querySelector("[data-app]") !== null`);
			await opening(page, "open-target", A);
			await at(page, pathTo([pi, A], "?app=p4-test-app.app"));
			assert.deepEqual(await historyMoves(page), ["pushState"]);
		});
	});

	it("opens one off the path with the full path Locate answers, keeping the app", async () => {
		await paging("anna", async (page, { pi, A, C, O }) => {
			await page.open(pathTo([pi, A, C], "?app=p4-test-app.app"));
			await page.browser.wait(`document.querySelector("[data-app]") !== null`);
			await opening(page, "open-target", O);
			await at(page, pathTo([pi, A, O], "?app=p4-test-app.app"));
		});
	});

	it("names no choice outside an app: the page host resolves it in place", async () => {
		await paging("anna", async (page, { pi, A, C, N }) => {
			await page.open(pathTo([pi, A, C], "?view=p4-test-app.child"));
			await page.browser.wait(`document.querySelector("[data-child-own]") !== null`);
			const before = (await page.browser.history()).urls.length;
			await opening(page, "open-target", N);
			// N opens with the nested app: it draws there.
			await at(page, pathTo([pi, A, N], "?app=p4-test-app.nested"));
			assert.equal((await page.browser.history()).urls.length, before + 1, "one step, resolved in place");
		});
	});

	it("drops a pending call for a newer one, also one that waits itself", async () => {
		await paging("anna", async (page, { pi, A, C, N, O }) => {
			await recordFrames(page);
			await page.open(pathTo([pi, A, C], "?app=p4-test-app.app"));
			await page.browser.wait(HAS_APP);
			// N's path and then O's wait for their `Locate`: both off the shown path.
			await gateFrames(page, "pi.things.locate");
			await opening(page, "open-target", N);
			await gatedFrames(page);
			await opening(page, "open-target", O);
			// The dropped call releases its `Locate` unanswered: the release queues behind the gated hold.
			const [dropped] = await heldFrames(page);
			if (dropped?.kind !== "hold") throw new Error("the gate holds no Locate hold first");
			await eventually(
				() => heldFrames(page),
				(frames) => frames.some((frame) => frame.kind === "release" && frame.id === dropped.id),
			).catch(() => {
				throw new Error("the dropped call's Locate was never released unanswered");
			});
			await releaseFrames(page);
			await at(page, pathTo([pi, A, O], "?app=p4-test-app.app"));
			const { urls } = await page.browser.history();
			assert.equal(urls.filter((url) => url.includes(N)).length, 0, urls.join());
		});
	});

	it("joins a pending call of the same target: one Locate, one move", async () => {
		await paging("anna", async (page, { pi, A, C, N }) => {
			await recordFrames(page);
			await page.open(pathTo([pi, A, C], "?app=p4-test-app.app"));
			await page.browser.wait(HAS_APP);
			await gateFrames(page, "pi.things.locate");
			await opening(page, "open-target", N);
			await gatedFrames(page);
			await opening(page, "open-target", N);
			await opening(page, "open-target", N);
			// Every frame after the held hold waits behind it: a call that dropped the first and held anew would show.
			const held = await heldFrames(page);
			assert.equal(held.filter((frame) => frame.kind === "hold").length, 1, "one Locate for the three calls");
			assert.equal(held.filter((frame) => frame.kind === "release").length, 0, "none dropped");
			const entries = (await page.browser.history()).urls.length;
			await releaseFrames(page);
			await at(page, pathTo([pi, A, N], "?app=p4-test-app.nested"));
			assert.equal((await page.browser.history()).urls.length, entries + 1);
		});
	});

	it("shows a denied target Not available in place, with no history move, until the next navigation", async () => {
		await paging("anna", async (page, { pi, A, C, secret }) => {
			await page.open(pathTo([pi, A, C], "?app=p4-test-app.app"));
			await page.browser.wait(`document.querySelector("[data-app]") !== null`);
			const before = await page.browser.history();
			await opening(page, "open-target", secret);
			await page.browser.wait(`document.querySelector("[data-things-not-available]") !== null`);
			assert.equal(
				await page.browser.evaluate("location.pathname + location.search"),
				pathTo([pi, A, C], "?app=p4-test-app.app"),
			);
			assert.deepEqual((await page.browser.history()).urls, before.urls);
			await page.open(pathTo([pi, A], "?app=p4-test-app.app"));
			await page.browser.wait(`document.querySelector("[data-app]")?.dataset.focus === ""`);
		});
	});
});

describe("the page's view host across history moves", { skip: BROWSER_SKIP }, () => {
	// Opus, round 1, M1: the refusal was kept by the entry's key, so Back to the entry showed it again.
	it("ends a refusal's Not available at the next move, and Back to its entry shows the page again", async () => {
		await paging("anna", async (page, { pi, A, C, secret }) => {
			await page.open(pathTo([pi, A, C], "?app=p4-test-app.app"));
			await page.browser.wait(HAS_APP);
			await opening(page, "open-target", A);
			await at(page, pathTo([pi, A], "?app=p4-test-app.app"));
			await page.browser.back();
			await at(page, pathTo([pi, A, C], "?app=p4-test-app.app"));
			await page.browser.wait(HAS_APP);
			await opening(page, "open-target", secret);
			await page.browser.wait(NOT_AVAILABLE);
			await page.browser.forward();
			await at(page, pathTo([pi, A], "?app=p4-test-app.app"));
			await page.browser.wait(HAS_APP);
			await page.browser.back();
			await at(page, pathTo([pi, A, C], "?app=p4-test-app.app"));
			await page.browser.wait(`document.querySelector("[data-app]")?.dataset.focus === ${JSON.stringify(`w.${C}`)}`);
		});
	});

	// Astra, round 1, must 2: the same refusal coming back as Forward revisited its entry.
	it("shows no refusal when Forward revisits the entry it was shown on", async () => {
		await paging("anna", async (page, { pi, A, C }) => {
			const start = pathTo([pi, A, C], "?app=p4-test-app.app");
			const tab = pathTo([pi, A, C], "/-/t2?app=p4-test-app.app");
			await page.open(start);
			await page.browser.click(`[data-tab-go="t2"]`);
			await at(page, tab);
			await opening(page, "open-target", "missing-id");
			await page.browser.wait(NOT_AVAILABLE);
			await page.browser.back();
			await at(page, start);
			await page.browser.wait(HAS_APP);
			await page.browser.forward();
			await at(page, tab);
			await page.browser.wait(`document.querySelector("[data-app]")?.dataset.tab === "t2"`);
			assert.equal(await page.browser.evaluate(NOT_AVAILABLE), false);
		});
	});

	// Astra, round 1, must 1: a late answer pushed its target after Back, dropping the forward entry.
	it("drops a pending open at Back: its late answer moves nothing, its hold released", async () => {
		await paging("anna", async (page, { pi, A, C, N }) => {
			await recordFrames(page);
			const start = pathTo([pi, A, C], "?app=p4-test-app.app");
			await page.open(start);
			await page.browser.click(`[data-tab-go="t2"]`);
			await at(page, pathTo([pi, A, C], "/-/t2?app=p4-test-app.app"));
			await gateFrames(page, "pi.things.locate");
			await opening(page, "open-target", N);
			await gatedFrames(page);
			const [pending] = await heldFrames(page);
			if (pending?.kind !== "hold") throw new Error("the gate holds no Locate hold first");
			await page.browser.back();
			await at(page, start);
			await releaseFrames(page);
			await eventually(
				() => sentFrames(page),
				(frames) => frames.some((frame) => frame.kind === "release" && frame.id === pending.id),
			).catch(() => {
				throw new Error("the dropped open's Locate was never released");
			});
			// Two frames: whatever the answer would have done is done.
			await page.browser.evaluate("new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))");
			assert.equal(await page.browser.evaluate("location.pathname + location.search"), start);
			// The forward entry stays: nothing pushed over it.
			const { urls } = await page.browser.history();
			assert.ok(urls.at(-1)?.endsWith(pathTo([pi, A, C], "/-/t2?app=p4-test-app.app")), urls.join());
		});
	});
});

describe("the page's view host and a sheet over the screen", { skip: BROWSER_SKIP }, () => {
	// A sheet shares its screen's id, so Back from it is no move to another screen: the entry it was asked from goes.
	it("drops a pending open asked from a sheet at Back: its late answer moves nothing", async () => {
		await paging("anna", async (page, { pi, A, C, N }) => {
			await recordFrames(page);
			const start = pathTo([pi, A, C], "?app=p4-test-app.app");
			await page.open(start);
			await page.browser.wait(HAS_APP);
			await page.browser.click("[data-probe-sheet-open]");
			await page.browser.wait(`document.querySelector("[data-probe-sheet]") !== null`);
			await gateFrames(page, "pi.things.locate");
			await page.browser.type("[data-probe-sheet] [data-open-id]", N);
			await page.browser.click("[data-probe-sheet] [data-open-target]");
			await gatedFrames(page);
			const [pending] = await heldFrames(page);
			if (pending?.kind !== "hold") throw new Error("the gate holds no Locate hold first");
			await page.browser.back();
			await page.browser.wait(`document.querySelector("[data-probe-sheet]") === null`);
			await at(page, start);
			await releaseFrames(page);
			await eventually(
				() => sentFrames(page),
				(frames) => frames.some((frame) => frame.kind === "release" && frame.id === pending.id),
			).catch(() => {
				throw new Error("the dropped open's Locate was never released");
			});
			// Two frames: whatever the answer would have done is done.
			await page.browser.evaluate("new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))");
			assert.equal(await page.browser.evaluate("location.pathname + location.search"), start);
		});
	});

	// Astra, coding round-1 recheck: leaving the entry and coming back to it before the answer still drops the open.
	it("drops a pending open at the first departure from its entry, also when the page comes back to it", async () => {
		await paging("anna", async (page, { pi, A, C, N }) => {
			await recordFrames(page);
			const start = pathTo([pi, A, C], "?app=p4-test-app.app");
			await page.open(start);
			await page.browser.wait(HAS_APP);
			await gateFrames(page, "pi.things.locate");
			await page.browser.type("[data-open-id]", N);
			await page.browser.click("[data-open-target]");
			await gatedFrames(page);
			const [pending] = await heldFrames(page);
			if (pending?.kind !== "hold") throw new Error("the gate holds no Locate hold first");
			// A sheet over the same screen: another entry; Back returns to the open's own entry.
			await page.browser.click("[data-probe-sheet-open]");
			await page.browser.wait(`document.querySelector("[data-probe-sheet]") !== null`);
			await page.browser.back();
			await page.browser.wait(`document.querySelector("[data-probe-sheet]") === null`);
			await at(page, start);
			await releaseFrames(page);
			await eventually(
				() => sentFrames(page),
				(frames) => frames.some((frame) => frame.kind === "release" && frame.id === pending.id),
			).catch(() => {
				throw new Error("the dropped open's Locate was never released");
			});
			await page.browser.evaluate("new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))");
			assert.equal(await page.browser.evaluate("location.pathname + location.search"), start);
		});
	});

	it("opens a target asked from a sheet once its path is in, the sheet's entry taken", async () => {
		await paging("anna", async (page, { pi, A, C, N }) => {
			const start = pathTo([pi, A, C], "?app=p4-test-app.app");
			await page.open(start);
			await page.browser.wait(HAS_APP);
			const before = (await page.browser.history()).index;
			await page.browser.click("[data-probe-sheet-open]");
			await page.browser.wait(`document.querySelector("[data-probe-sheet]") !== null`);
			await page.browser.type("[data-probe-sheet] [data-open-id]", N);
			await page.browser.click("[data-probe-sheet] [data-open-target]");
			// N opens with the nested app: the move goes there.
			await at(page, pathTo([pi, A, N], "?app=p4-test-app.nested"));
			assert.equal((await page.browser.history()).index, before + 1);
		});
	});
});

describe("openTarget in a Settings face", { skip: BROWSER_SKIP }, () => {
	// Mario's screenshot: the game lab's ⚙ opened its Settings as a page no app drew ("Apps ▾").
	it("stays in an app that shows Settings faces itself; its place's /settings address is replaced by it", async () => {
		await paging("anna", async (page, { pi, A, C, N, M }) => {
			await page.open(pathTo([pi, A, N, M], "?app=p4-test-app.nested"));
			await page.browser.wait(HAS_APP);
			const before = (await page.browser.history()).index;
			await page.browser.type("[data-open-id]", N);
			await page.browser.click("[data-open-settings]");
			await at(page, pathTo([pi, A, N], "/-/settings?app=p4-test-app.nested"));
			await page.browser.wait(
				`document.querySelector('[data-app="p4-test-app.nested"]')?.dataset.tab === "settings"`,
			);
			assert.equal((await page.browser.history()).index, before + 1);
			await page.browser.back();
			await at(page, pathTo([pi, A, N, M], "?app=p4-test-app.nested"));
			await page.open(pathTo([pi, A, N, M], "/settings"));
			const loaded = (await page.browser.history()).index;
			await at(page, pathTo([pi, A, N, M], "/-/settings?app=p4-test-app.nested"));
			assert.equal((await page.browser.history()).index, loaded, "replaced in place");
			// Drawing a place its path gives another app (the switcher's view of C, under A's test app): the Settings face
			// opened there stays in the app drawing the page.
			await page.open(pathTo([pi, A, C], "?app=p4-test-app.nested"));
			await page.browser.wait(HAS_APP);
			await page.browser.type("[data-open-id]", C);
			await page.browser.click("[data-open-settings]");
			await at(page, pathTo([pi, A, C], "/-/settings?app=p4-test-app.nested"));
		});
	});

	// Astra, round 1, must 4: a person or a group has no Settings face; asked for, it opens naming no choice.
	it("opens a workspace's Settings face, and a person, which has none, naming no choice", async () => {
		await paging("anna", async (page, { pi, A, C }, writes) => {
			const pat = await writes.person("Pat", ids.workspace(A));
			await page.open(pathTo([pi, A, C], "?app=p4-test-app.app"));
			await page.browser.wait(HAS_APP);
			await page.browser.type("[data-open-id]", A);
			await page.browser.click("[data-open-settings]");
			await at(page, pathTo([pi, A], "/settings"));
			await page.open(pathTo([pi, A, C], "?app=p4-test-app.app"));
			await page.browser.wait(HAS_APP);
			await page.browser.type("[data-open-id]", A);
			await page.browser.type("[data-open-person]", pat);
			await page.browser.click("[data-open-settings]");
			// No choice named: the page resolves it, A's app (its Opens with) drawing the person.
			await at(page, pathTo([pi, A], `/p/${pat}?app=p4-test-app.app`));
			await page.browser.wait(
				`document.querySelector("[data-app]")?.dataset.focus === ${JSON.stringify(`p.${A}.${pat}`)}`,
			);
		});
	});
});

describe("openTarget inside an app", { skip: BROWSER_SKIP }, () => {
	// One rule for moves and links (Mario, 2026-12-12): "clicking on a workspace/thing with open in just opens that shit
	// in its app"; anything else stays in the app drawing the page, also one the switcher named.
	it("hands over to the app the place's own Opens with names, else stays; a view asked only where the move leaves the app", async () => {
		await paging("anna", async (page, { pi, A, C, N, M, O, person }, writes) => {
			// Below N (opening with the nested app) a workspace opening with the test app: the move goes there.
			const deeper = await writes.workspace("Deeper app", ids.workspace(N), ids.kind("p4-test-app.app"));
			// Beside A a workspace Anna is in: nothing on its path opens with an app.
			const place = await writes.workspace("Place", pi);
			await writes.role({ kind: "person", person: person.anna }, "editor", { workspace: place });
			await page.open(pathTo([pi, A, N, M], "?app=p4-test-app.nested"));
			await page.browser.wait(HAS_APP);
			await opening(page, "open-target", deeper);
			await at(page, pathTo([pi, A, N, deeper], "?app=p4-test-app.app"));
			await page.open(pathTo([pi, A, N, M], "?app=p4-test-app.nested"));
			await page.browser.wait(HAS_APP);
			// N, on the shown path: it picks the nested app itself, which stays.
			await opening(page, "open-target", N);
			await at(page, pathTo([pi, A, N], "?app=p4-test-app.nested"));
			// A, above N, opens with the test app: the nested app hands over to it.
			await opening(page, "open-target", A);
			await at(page, pathTo([pi, A], "?app=p4-test-app.app"));
			// The global app, as the switcher shows C in it: O has no Opens with of its own (A's above it doesn't count), so
			// the move stays in the global app.
			await page.open(pathTo([pi, A, C], "?app=p4-test-app.global"));
			await page.browser.wait(HAS_APP);
			await opening(page, "open-target", O);
			await at(page, pathTo([pi, A, O], "?app=p4-test-app.global"));
			await page.open(pathTo([pi, A, C], "?app=p4-test-app.app"));
			await page.browser.wait(HAS_APP);
			// The workspace: no Opens with of its own, the test app stays, and can't show it.
			await opening(page, "open-target", place);
			await at(page, pathTo([pi, place], "?app=p4-test-app.app"));
			await page.browser.wait(`document.querySelector("[data-things-app-cannot-show]") !== null`);
			await page.open(pathTo([pi, A, C], "?app=p4-test-app.app"));
			await page.browser.wait(HAS_APP);
			// A view asked: kept in the app where the move stays, the view named where it leaves the app.
			await opening(page, "open-view", A);
			await at(page, pathTo([pi, A], "?app=p4-test-app.app"));
			await page.browser.wait(HAS_APP);
			await opening(page, "open-view", N);
			await at(page, pathTo([pi, A, N], "?view=p4-test-app.wide"));
		});
	});
});

describe("useOpenWorkspace", { skip: BROWSER_SKIP }, () => {
	it("leaves for the workspace's own address, keeping no app; Back returns", async () => {
		await paging("anna", async (page, { pi, A, C, N }) => {
			await page.open(pathTo([pi, A, C], "?app=p4-test-app.global"));
			await page.browser.wait(`document.querySelector("[data-app]") !== null`);
			await opening(page, "go-to", N);
			// No app named: the page host picks the app N's Opens with names.
			await at(page, pathTo([pi, A, N], "?app=p4-test-app.nested"));
			await page.browser.back();
			await at(page, pathTo([pi, A, C], "?app=p4-test-app.global"));
		});
	});

	// Astra, round 1, must 3: Go to used a host with no page, so a failed one said nothing.
	it("shows a workspace denied or gone Not available in place, the address unmoved", async () => {
		await paging("anna", async (page, { pi, A, C }) => {
			const start = pathTo([pi, A, C], "?app=p4-test-app.app");
			await page.open(start);
			await page.browser.wait(HAS_APP);
			const before = await page.browser.history();
			await opening(page, "go-to", "missing-id");
			await page.browser.wait(NOT_AVAILABLE);
			assert.equal(await page.browser.evaluate("location.pathname + location.search"), start);
			assert.deepEqual((await page.browser.history()).urls, before.urls);
		});
	});
});
