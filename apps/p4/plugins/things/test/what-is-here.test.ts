// What is here (`what-is-here.tsx`) in a browser on the real store, at the desktop's and the phone's widths: a Hide
// holder gets the rows here (a bare one where they aren't let in but may move it), then from above with their Hide
// switches (a switch turned off writes it, and the row joins the hidden ones) and the hidden ones folded, the default
// "Show things from above" (it writes `setShowsThings`, and the switch follows `info.showsThings`); a Participant gets
// the rows and no switch, no default, no Add; every row opens: a bare row its Settings face, a let-in row's name its
// view, through the view host; every row at once, by name; rows that arrive open no registry read of their own. Its
// parts (the making table's rows 6-8, 18, 20-24): Applies here's defaults from above by name (no Hide, not under From
// above), their Settings part held only while its disclosure is open and read-only, Override here starting from them, Use the one above again confirming what applies after; a quiet place's
// none applying, Make one here, Show bringing Pi's back; a Participant reading only; a fixed one here without Use the
// one above again; a one-per-place kind's "<Kind> here" (Add one here, the one here, the ones above read-only); Here's
// disclosure holding a thing's part only while open, its Remove deleting (its Move: `what-is-here-move.test.ts`).
// Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { KindName, ThingId } from "@earendil-works/p4/v1";
import { BROWSER_SKIP, DESKTOP, ids, PHONE } from "@earendil-works/p4/v1/testing";
import { eventually } from "../../../test/until.ts";
import { BY } from "./kind-server.ts";
import { onEveryPage, type PageWorld, pageWorld } from "./page-world.ts";
import { marksNoAccess } from "./share-page.ts";
import { paging, pathTo } from "./test-app-page.ts";

/** Plan made in Team and Groceries in Pi (coming down to Team). */
async function planAndGroceries(w: PageWorld): Promise<{ plan: ThingId; groceries: ThingId }> {
	return { plan: await w.thing("Plan"), groceries: await w.thing("Groceries", { workspace: w.pi }) };
}

describe("What is here", { skip: BROWSER_SKIP }, () => {
	for (const viewport of [DESKTOP, PHONE]) {
		it(`a Hide holder's rows, switches, folded hidden rows and default (${viewport.phone ? "phone" : "desktop"})`, async () => {
			const w = await pageWorld({ viewport, colorScheme: viewport.phone ? "dark" : "light" });
			try {
				const { plan, groceries } = await planAndGroceries(w);
				// Tools lets the page's person not in (her own None row on it): a bare row for her Move here.
				const tools = await w.thing("Tools");
				await w.role(w.party, "none", { thing: tools });
				const old = await w.thing("Old", { workspace: w.pi });
				await w.hide({ kind: "thing", thing: ids.thing(old) });
				await w.probe("what");
				await w.shows(`[data-things-row="${groceries}"] [data-things-hide="${groceries}"]`);
				assert.ok(
					await w.gone(`[data-things-row="${plan}"] [data-things-hide]`),
					"nothing to hide of what is here",
				);
				await w.shows(`[data-things-row="${tools}"][data-things-bare]`);
				await w.shows(`[data-things-open="${tools}"]`);
				assert.ok(await w.gone(`[data-things-row="${old}"]`), "hidden rows folded");
				await w.page.browser.click(`[data-things-hidden-fold="above"]`);
				await w.shows(`[data-things-row="${old}"][data-things-hidden]`);
				if (viewport.phone) await w.shows(`[data-things-row="${plan}"][data-narrow]`);
				// The row's switch writes the thing's switch here (`hideThing`), as the person; the row joins the hidden.
				await w.page.browser.click(`[data-things-hide="${groceries}"]`);
				await eventually(
					() =>
						w.store(async (store, ctx) => (await store.switches.here.page({ workspace: w.team }, 10, ctx)).items),
					(rows) => rows.some(({ item, shown }) => item.kind === "thing" && item.thing === groceries && !shown),
				);
				await w.shows(`[data-things-row="${groceries}"][data-things-hidden]`);
				// The default: written, and the switch follows the workspace's info.
				await w.page.browser.click(`[data-things-shows-things]`);
				await w.page.browser.wait(
					`document.querySelector("[data-things-shows-things]").getAttribute("aria-checked") === "false"`,
				);
				const line = await w.store(
					async (store, ctx) => (await store.workspaces.one.page({ workspace: w.team }, 1, ctx)).items[0],
				);
				assert.equal(line?.showsThings, false);
				assert.deepEqual(w.page.browser.errors, []);
			} finally {
				await w.close();
			}
		});
	}

	it("a Participant: rows only, no switch, no default, no Add", async () => {
		const w = await pageWorld({ as: "participant" });
		try {
			const { groceries } = await planAndGroceries(w);
			await w.probe("what");
			await w.shows(
				`[data-things-what-is-here][data-things-held] [data-things-row="${groceries}"] [data-things-from="above"]`,
			);
			assert.ok(await w.gone("[data-things-hide]"));
			assert.ok(await w.gone("[data-things-shows-things]"));
			assert.ok(await w.gone("[data-things-new]"));
		} finally {
			await w.close();
		}
	});

	it("a bare row opens its Settings face; a let-in row's name opens its view; every row at once", async () => {
		// An Editor: Move here, her own None row on the bare one (an Admin's role would pass it).
		const w = await pageWorld();
		try {
			const bare = await w.thing("A tools");
			await w.role(w.party, "none", { thing: bare });
			const notes: string[] = [];
			for (let i = 0; i < 55; i++) notes.push(await w.thing(`Note ${String(i).padStart(2, "0")}`));
			await w.probe("what");
			await w.shows(`[data-things-row="${bare}"][data-things-bare]`);
			// Whole: the 56 rows at once, by name, no More.
			await w.page.browser.wait(
				`document.querySelectorAll("[data-things-rows=here] [data-things-row]").length === 56`,
			);
			assert.ok(await w.gone(`[data-things-more="here"]`));
			assert.equal(
				await w.page.browser.evaluate(
					`document.querySelector("[data-things-rows=here] [data-things-row]").getAttribute("data-things-row")`,
				),
				bare,
			);
			// Listed with no "no access" mark: every row a reader sees opens.
			assert.equal(await marksNoAccess(w), false);
			await w.page.browser.click(`[data-things-open="${bare}"]`);
			// Its Settings face, through the view host.
			await w.page.browser.wait(`location.pathname === "/w/${w.pi}/${w.team}/t/${bare}/settings"`);
			await w.page.browser.back();
			await w.page.browser.wait(`!location.pathname.includes("/t/")`);
			await w.page.browser.click(`[data-things-open="${notes[0]}"]`);
			await w.page.browser.wait(`location.pathname === "/w/${w.pi}/${w.team}/t/${notes[0]}"`);
		} finally {
			await w.close();
		}
	});
});

describe("What is here's cost", { skip: BROWSER_SKIP }, () => {
	// Astra, round 1, should 5: each row read the view registries itself, two subscriptions per row for a later click.
	it("rows that arrive open no registry read of their own", async () => {
		await paging("anna", async (page, { pi, A }, writes) => {
			const first = await writes.thing("First", { workspace: ids.workspace(A) });
			await page.open(pathTo([pi, A], "/settings"));
			const visible = (id: string) =>
				page.browser.wait(`document.querySelector('[data-things-open="${id}"]') !== null`);
			await visible(first);
			const reads = () => page.browser.evaluate<Record<string, number>>("window.registryReads");
			const before = await reads();
			for (const name of ["Second", "Third", "Fourth"])
				await visible(await writes.thing(name, { workspace: ids.workspace(A) }));
			const after = await reads();
			const added = (name: string) => (after[name] ?? 0) - (before[name] ?? 0);
			assert.deepEqual([added("p4.things.interface-views"), added("p4.things.pages")], [0, 0]);
		});
	});
});

describe("What is here on every page", { skip: BROWSER_SKIP }, () => {
	onEveryPage("what-is-here", async (w, role) => {
		const { groceries } = await planAndGroceries(w);
		await w.probe("what");
		// Absence is read only once the workspace's reference is in: what the switches and Add come from.
		await w.shows(`[data-things-what-is-here][data-things-held] [data-things-row="${groceries}"]`);
		// Hide's switches and Add from Editor up (the owner is Admin at Pi); a Participant, a Viewer or a guest neither.
		if (role === "owner" || role === "admin" || role === "editor") {
			await w.shows(`[data-things-hide="${groceries}"]`);
			await w.shows("[data-things-new]");
		} else {
			assert.ok(await w.gone(`[data-things-hide="${groceries}"]`));
			assert.ok(await w.gone("[data-things-new]"));
		}
	});
});

const DEFAULTS = "p4.sessions.defaults";
const INSTRUCTIONS = "p4.prompt.instructions";

/** Applies here's entry of the session defaults, drawn from `from` ("here", "above", "none"). */
const defaultsFrom = (from: string) => `[data-things-applies="${DEFAULTS}"][data-things-applies-from="${from}"]`;

/** Confirms the open confirm. */
async function confirm(w: PageWorld): Promise<void> {
	await w.shows("[data-things-confirm] [data-things-confirm-yes]");
	await w.page.browser.click("[data-things-confirm-yes]");
	await w.page.browser.wait(`document.querySelector("[data-things-confirm]") === null`);
}

describe("What is here's parts", { skip: BROWSER_SKIP }, () => {
	for (const viewport of [DESKTOP, PHONE]) {
		const width = viewport.phone ? "phone" : "desktop";
		it(`Applies here: from above read-only, Override here from it, Use the one above again with a confirm (${width})`, async () => {
			const w = await pageWorld({ viewport });
			try {
				const { browser } = w.page;
				await w.probe("what");
				await w.shows(defaultsFrom("above"));
				const above = await browser.evaluate<string>(
					`document.querySelector('${defaultsFrom("above")} [data-things-applies-thing]').getAttribute("data-things-applies-thing")`,
				);
				// A shown override thing from above has no Hide (Override here instead); it is not under From above.
				assert.ok(await w.gone(`[data-things-applies="${DEFAULTS}"] [data-things-hide]`));
				assert.ok(await w.gone(`[data-things-rows="above"] [data-things-row="${above}"]`));
				await browser.click(`[data-things-override="${DEFAULTS}"]`);
				await w.shows("[data-things-add-thing] [data-sessions-defaults-done]:not([disabled])");
				await browser.click("[data-things-add-thing] [data-sessions-defaults-done]");
				await w.shows(`${defaultsFrom("here")} [data-things-use-above="${DEFAULTS}"]`);
				// The add sheet's close went back first: the confirm's sheet opens on the entry it left.
				await browser.wait(`document.querySelector("[data-sheet-frame]") === null`);
				await browser.click(`[data-things-use-above="${DEFAULTS}"]`);
				// The confirm names whose apply after: Pi's.
				await w.shows("[data-things-confirm]");
				await browser.wait(
					`document.querySelector("[data-things-confirm]").textContent.includes("uses those of Pi again")`,
				);
				await confirm(w);
				await w.shows(defaultsFrom("above"));
				assert.deepEqual(browser.errors, []);
			} finally {
				await w.close();
			}
		});
	}

	it("Applies here's Settings part is held only while its disclosure is open, read-only for one from above", async () => {
		const w = await pageWorld();
		try {
			const { browser } = w.page;
			await w.probe("what");
			// Drawn whole (its parts all in), so the click lands where it aims.
			await w.shows(`[data-things-what-is-here][data-things-held] [data-things-rows="above"]`);
			await w.shows(defaultsFrom("above"));
			assert.ok(await w.gone(`[data-things-applies="${DEFAULTS}"] [data-sessions-defaults]`), "closed: no part");
			await browser.click(`${defaultsFrom("above")} [data-things-disclose]`);
			await w.shows(`${defaultsFrom("above")} [data-things-disclosed] [data-sessions-defaults]`);
			// Read-only: the form offers no Save, and its controls are disabled.
			assert.ok(await w.gone(`${defaultsFrom("above")} [data-sessions-defaults-done]`));
			assert.equal(
				await browser.evaluate(
					`document.querySelector('${defaultsFrom("above")} [data-sessions-shared]').hasAttribute("data-disabled")`,
				),
				true,
			);
			await browser.click(`${defaultsFrom("above")} [data-things-disclose]`);
			await browser.wait(
				`document.querySelector('[data-things-applies="${DEFAULTS}"] [data-sessions-defaults]') === null`,
			);
			assert.deepEqual(browser.errors, []);
		} finally {
			await w.close();
		}
	});

	it("a quiet place: none applies (hidden here), Show brings Pi's back; Make one here meanwhile", async () => {
		const w = await pageWorld();
		try {
			const { browser } = w.page;
			await w.store((store, ctx) => store.setDefaults({ workspace: w.team, showsThings: false }, ctx));
			await w.probe("what");
			await w.shows(`${defaultsFrom("none")} [data-things-none-applies]`);
			assert.match(await browser.text(`${defaultsFrom("none")} [data-things-none-applies]`), /hidden here/);
			await w.shows(`${defaultsFrom("none")} [data-things-override="${DEFAULTS}"]`);
			assert.equal(await browser.text(`[data-things-override="${DEFAULTS}"]`), "Make one here");
			await browser.click(`[data-things-hidden-above="${DEFAULTS}"] [data-things-hide]`);
			await w.shows(defaultsFrom("above"));
			assert.deepEqual(browser.errors, []);
		} finally {
			await w.close();
		}
	});

	it("a Participant: what applies read-only, no Override here, Use the one above again, Remove or Add one here", async () => {
		const w = await pageWorld({ as: "participant" });
		try {
			await w.probe("what");
			await w.shows(defaultsFrom("above"));
			assert.ok(await w.gone(`[data-things-override="${DEFAULTS}"]`));
			assert.ok(await w.gone("[data-things-use-above]"));
			assert.ok(await w.gone(`[data-things-add-one="${INSTRUCTIONS}"]`));
		} finally {
			await w.close();
		}
	});

	it("a fixed one here (Pi's own, seeded) is edited there, with no Use the one above again", async () => {
		const w = await pageWorld({ as: "owner" });
		try {
			await w.probe("what", { w: w.pi });
			await w.shows(defaultsFrom("here"));
			assert.ok(await w.gone("[data-things-use-above]"));
		} finally {
			await w.close();
		}
	});

	it("<Kind> here for a one-per-place kind: Add one here, then the one here; Pi's above read-only; From above leaves it out", async () => {
		const w = await pageWorld({ as: "owner" });
		try {
			const { browser } = w.page;
			const pis = await w.thing("Pi's rules", { workspace: w.pi, kind: ids.kind(INSTRUCTIONS) });
			await w.probe("what");
			const section = `[data-things-one-per-place="${INSTRUCTIONS}"]`;
			await w.shows(`${section} [data-things-row="${pis}"]`);
			// Drawn whole (its parts and Here's "+ New" in, nothing above the section moving), so the click lands where it aims.
			await w.shows(`[data-things-what-is-here][data-things-held] [data-things-new]`);
			assert.ok(await w.gone(`[data-things-rows="above"] [data-things-row="${pis}"]`));
			// Pi's, from above: its part on demand, read-only.
			await browser.click(`${section} [data-things-disclose="${pis}"]`);
			await w.shows(`${section} [data-things-disclosed="${pis}"]`);
			await browser.click(`[data-things-add-one="${INSTRUCTIONS}"]`);
			await w.shows("[data-things-add-thing] [data-things-make-go]:not([disabled])");
			await browser.click("[data-things-add-thing] [data-things-make-go]");
			await w.shows(`${section} [data-things-one-here]`);
			assert.ok(await w.gone(`[data-things-add-one="${INSTRUCTIONS}"]`));
			// Every one on the path applies: Pi's still listed above.
			await w.shows(`${section} [data-things-row="${pis}"]`);
			assert.deepEqual(browser.errors, []);
		} finally {
			await w.close();
		}
	});

	it("Here: a thing's disclosure holds its Settings part only while open; Remove confirms and deletes it", async () => {
		const w = await pageWorld();
		try {
			const { browser } = w.page;
			const plan = await w.thing("Plan");
			await w.recordFrames();
			await w.probe("what");
			await w.shows(`[data-things-row="${plan}"]`);
			const notesHolds = async () =>
				(await w.holds()).filter(({ contract }) => contract === "p4.notes.notes").length;
			assert.equal(await notesHolds(), 0, "no row's thing held while closed");
			await browser.click(`[data-things-disclose="${plan}"]`);
			await w.shows(`[data-things-disclosed="${plan}"] [data-things-remove="${plan}"]`);
			await eventually(notesHolds, (count) => count === 1);
			await browser.click(`[data-things-remove="${plan}"]`);
			await confirm(w);
			await browser.wait(`document.querySelector('[data-things-row="${plan}"]') === null`);
			const left = await w.store(async (store, ctx) => (await store.things.one.page({ thing: plan }, 1, ctx)).items);
			assert.deepEqual(left, [], "removing is deleting");
		} finally {
			await w.close();
		}
	});
});

/**
 * A script for a page's new documents: the kinds view's hold is never sent, each answer the page reads is counted
 * (`window.received`), and the count when the management listing was asked is kept (`window.listingAsked`).
 */
const NO_KINDS = `{
	window.received = 0;
	const Socket = WebSocket;
	window.WebSocket = class extends Socket {
		constructor(...args) {
			super(...args);
			this.addEventListener("message", () => { window.received += 1; });
		}
	};
	const send = Socket.prototype.send;
	Socket.prototype.send = function (data) {
		const bytes = ArrayBuffer.isView(data) ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength) : new Uint8Array(data);
		const text = typeof data === "string" ? data : new TextDecoder().decode(bytes);
		if (text.includes("p4.things.kinds")) return;
		if (text.includes("p4.things.managed-things-list") && window.listingAsked === undefined) window.listingAsked = window.received;
		return send.call(this, data);
	};
}`;

/** Session defaults made in Team as the store (`name`). */
function makeDefaults(w: PageWorld, name: string) {
	const defaults = { model: null, shared: true, location: null, opensWith: null };
	return w.store((store, ctx) =>
		store.make({ kind: DEFAULTS as KindName, name, workspace: w.team, by: BY, input: { defaults } }, ctx),
	);
}

describe("What is here's parts under the round-1 review's traces", { skip: BROWSER_SKIP }, () => {
	for (const viewport of [DESKTOP, PHONE]) {
		const width = viewport.phone ? "phone" : "desktop";

		it(`Use the one above again removes the one confirmed, never its replacement (${width})`, async () => {
			const w = await pageWorld({ viewport });
			try {
				const { browser } = w.page;
				const first = await makeDefaults(w, "original");
				await w.probe("what");
				await browser.click(`[data-things-use-above="${DEFAULTS}"]`);
				await w.shows("[data-things-confirm-yes]");
				// Meanwhile another page replaces it.
				await w.store((store, ctx) => store.remove({ workspace: w.team, thing: first }, ctx));
				const next = await makeDefaults(w, "replacement");
				await w.shows(`[data-things-applies-thing="${next}"]`);
				await browser.click("[data-things-confirm-yes]");
				await browser.wait(
					`document.querySelector("[data-things-confirm-yes]") === null || document.querySelector("[data-things-confirm] [data-things-error]") !== null`,
				);
				const left = await w.store(
					async (store, ctx) => (await store.things.one.page({ thing: next }, 1, ctx)).items,
				);
				assert.equal(left.length, 1, "the replacement stays");
			} finally {
				await w.close();
			}
		});

		it(`a Defaults here the reader only manages is not the one in effect; its Use the one above again stays (${width})`, async () => {
			const w = await pageWorld({ viewport });
			try {
				const local = await makeDefaults(w, "local");
				await w.role(w.party, "none", { thing: local });
				await w.probe("what");
				// The one in effect is the readable one from above (Pi's), named, its part on demand; the bare one isn't named.
				await w.shows(`${defaultsFrom("above")} [data-things-disclose]`);
				assert.ok(await w.gone(`[data-things-applies-thing="${local}"]`));
				// The one here keeps its management: Use the one above again removes it.
				await w.shows(`[data-things-use-above="${DEFAULTS}"]`);
				assert.ok(await w.gone(`[data-things-override="${DEFAULTS}"]`), "one is here already");
				await w.page.browser.click(`[data-things-use-above="${DEFAULTS}"]`);
				await confirm(w);
				await eventually(
					() => w.store(async (store, ctx) => (await store.things.one.page({ thing: local }, 1, ctx)).items),
					(items) => items.length === 0,
				);
			} finally {
				await w.close();
			}
		});

		it(`the kinds coming late never put a thing from above under Here (${width})`, async () => {
			const w = await pageWorld({ viewport });
			try {
				const { browser } = w.page;
				const above = await w.thing("Above", { workspace: w.pi });
				// The kinds' hold never leaves the page; every answer the page reads is counted, the listing's request marked.
				await browser.call("Page.addScriptToEvaluateOnNewDocument", { source: NO_KINDS });
				await w.probe("what");
				await browser.wait("window.listingAsked !== undefined && window.received > window.listingAsked");
				// The listing's answer is in (the next answer read after its request); two frames for React to draw it.
				await browser.evaluate("new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))");
				assert.ok(await w.gone(`[data-things-row="${above}"]`), "nothing split before the kinds are in");
			} finally {
				await w.close();
			}
		});
	}

	it("a phone's small controls are 48 px to hit: + New, a row's disclosure and its Hide switch", async () => {
		const w = await pageWorld({ viewport: PHONE });
		try {
			await w.thing("Plan");
			await w.thing("Above", { workspace: w.pi });
			await w.probe("what");
			await w.shows("[data-things-rows='above'] [data-things-hide]");
			await w.shows("[data-things-rows='here'] [data-things-disclose]");
			// A tap 20 px off the control's center, any side, still lands on it (the switch's area reaches past its graphic).
			const reach = await w.page.browser.evaluate<
				boolean[]
			>(`["[data-things-new]", "[data-things-rows='here'] [data-things-disclose]", "[data-things-rows='above'] [data-things-hide]"].map((selector) => {
				const control = document.querySelector(selector);
				control.scrollIntoView({ block: "center" });
				const r = control.getBoundingClientRect();
				const [x, y] = [r.left + r.width / 2, r.top + r.height / 2];
				// The control, or the area around it that is its (a switch's own ::after reaching past it).
				const area = control.closest("[data-narrow]") ?? control;
				// Points past the viewport's edge (a switch at a phone's right edge) are no tap anyone makes.
				const inside = ([dx, dy]) => x + dx < innerWidth && x + dx >= 0 && y + dy < innerHeight && y + dy >= 0;
				const taps = [[0, 20], [0, -20], [20, 0], [-20, 0]].filter(inside);
				return taps.every(([dx, dy]) => area.contains(document.elementFromPoint(x + dx, y + dy)));
			})`);
			assert.deepEqual(reach, [true, true, true]);
		} finally {
			await w.close();
		}
	});
});
