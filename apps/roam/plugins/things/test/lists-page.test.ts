// The list hooks (`lists-page.ts`) and the screen id (`useScreenId`), in a browser on the lists probe
// (`test/plugins/lists-probe/`), over the real things store and its World: a whole list's shape (unavailable while not
// admitted, ready with every row at once, a live change, unavailable after a revoke), one object for every screen
// asking it; each list's hold names its list (the rows come with its first answer, no follow of its own); a workspace's
// hold with its `info` and `children`; a paged list's (`more` with `moreAfter`); the params each hook sends (`of` a
// kind's name, `from`, `purpose`, the agents' `query`); `useLocate` unavailable and ready, live; `useSelection` holding
// its `since` as a param, its rows in the first answer; a page-wide paged list (`screen`) kept across navigations with
// no new hold; the screen id the same on Back to an entry and apart across entries, the first entry's its own, kept by
// a replace and a reload, so two cold pages of one person page their lists apart. Skipped without `PI_ROAM_BROWSER_TESTS=1`
// and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	type KindName,
	type Party,
	partyKey,
	QUERY_MAX,
	SIGN_IN_STORAGE,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { SignIns } from "@earendil-works/pi-roam/v1/server/sign-in";
import {
	BROWSER_SKIP,
	Browser,
	ids,
	type OpenedPage,
	type PageWorld,
	Place,
	pageWorld,
} from "@earendil-works/pi-roam/v1/testing";
import {
	gatedFrames,
	gateFrames,
	heldFrames,
	recordFrames,
	releaseFrames,
	sentFrames,
	sentHolds,
} from "../../../test/page-tools.ts";
import { eventually } from "../../../test/until.ts";

/** The probe and a second kind (cards) for `of`. */
const PLUGINS = ["test/plugins/lists-probe", "test/plugins/chrome-kinds"];

/** Who writes the cases' rows. */
const BY = { kind: "plugin", plugin: ids.plugin("test.maker") } as const;

/** A page test on the lists probe as Anna, a member of Team; closed however `fn` ends. */
async function probing(fn: (w: PageWorld) => Promise<void>) {
	const w = await pageWorld({ plugins: PLUGINS });
	try {
		await fn(w);
		assert.deepEqual(w.page.browser.errors, []);
	} finally {
		await w.close();
	}
}

/** A row the probe shows, as far as finding one goes. */
type Shown = {
	readonly thing?: string;
	readonly workspace?: string;
	readonly partyKey?: string;
	readonly name?: string;
	readonly archivedAt?: number;
};

/** A shown row's key: its thing, workspace or party key, whichever its list's rows carry. */
const keyOf = (row: Shown) => row.thing ?? row.workspace ?? row.partyKey;

/** What the probe shows as its hook's answer. */
async function answer(page: OpenedPage): Promise<{
	kind: KindName;
	rows?: Shown[];
	moreAfter?: boolean;
	placement?: string;
	path?: { readonly workspace: WorkspaceId }[];
	row?: Shown;
	children?: Shown[];
	info?: Readonly<Record<string, unknown>>;
	makes?: string;
}> {
	return JSON.parse(await page.browser.text("[data-answer]"));
}

/** Waits until the probe's answer passes `done`. */
async function shows(page: OpenedPage, done: string): Promise<void> {
	await page.browser.wait(
		`(() => { const a = JSON.parse(document.querySelector("[data-answer]")?.textContent || "null"); return a !== null && (${done}); })()`,
	);
}

/** A document's row of the things lists, as a reader let in on it sees it, from a workspace at `level` (Pi 0). */
const documentRow = (thing: string, name: string, level: number, from: string | null = null, shares = false) => ({
	thing,
	kind: DocumentKind.name,
	implements: "",
	name,
	view: null,
	from,
	level,
	hidden: false,
	available: true,
	letIn: true,
	fixed: false,
	kept: null,
	blocked: null,
	shares,
	// A document's kind asks no rung at a place (`placeAtLeast`): reached wherever.
	places: true,
});

/** A party's row in the people list and the picker. */
const partyRow = (party: Party, name: string) => ({ partyKey: partyKey(party), party, name, unnamed: false });

describe("the list hooks", { skip: BROWSER_SKIP }, () => {
	it("useThings: unavailable until admitted, then every row at once, a live change, unavailable after a revoke; `of` and `from` sent", async () => {
		await probing(async (w) => {
			const other = await w.workspace("Other", w.pi);
			for (let i = 0; i < 60; i += 1)
				await w.thing(`Doc ${String(i).padStart(2, "0")}`, { kind: DocumentKind.name, workspace: w.pi });
			// Neither shows: a card is no document (`of`), a document of Other's own is not from above (`from`).
			await w.thing("Card", { kind: ids.kind("roam-test-chrome-kinds.card"), workspace: w.pi });
			await w.thing("Here", { kind: DocumentKind.name, workspace: ids.workspace(other) });
			await w.probe("things", { w: other, of: "documents", from: "above" });
			await shows(w.page, `a.kind === "unavailable"`);
			await w.role(w.party, "editor", { workspace: ids.workspace(other) });
			// Whole: every row, no window.
			await shows(w.page, `a.kind === "ready" && a.rows.length === 60 && a.moreAfter === undefined`);
			const names = (await answer(w.page)).rows!.map(({ name }) => name).sort();
			assert.deepEqual(
				names,
				Array.from({ length: 60 }, (_, i) => `Doc ${String(i).padStart(2, "0")}`),
			);
			await w.thing("Apple", { kind: DocumentKind.name, workspace: w.pi });
			await shows(w.page, `a.kind === "ready" && a.rows.some((row) => row.name === "Apple")`);
			await w.role(w.party, undefined, { workspace: ids.workspace(other) });
			await shows(w.page, `a.kind === "unavailable"`);
		});
	});

	it("a whole list is one object for every screen asking it: a new entry holds nothing anew", async () => {
		await probing(async (w) => {
			await w.thing("A document", { kind: DocumentKind.name });
			const made = async () =>
				(await sentHolds(w.page)).filter(({ contract }) => contract === "pi.things.things-list").length;
			await recordFrames(w.page);
			await w.probe("things");
			await shows(w.page, `a.kind === "ready" && a.rows.some((row) => row.name === "A document")`);
			assert.equal(await made(), 1);
			// A new entry (another screen) asking the same list: the page's one reference, no screen id in its params.
			await w.page.browser.click("[data-navigate]");
			await w.page.browser.wait(`document.querySelector("[data-answer]") === null`);
			await w.page.browser.back();
			await shows(w.page, `a.kind === "ready" && a.rows.some((row) => row.name === "A document")`);
			assert.equal(await made(), 1);
		});
	});

	it("each list's hold names its list: the rows come with its first answer, no follow of its own", async () => {
		await probing(async (w) => {
			await w.thing("A document", { kind: DocumentKind.name });
			// The picker's people answer a Share holder (Admin).
			await w.role(w.party, "admin", { workspace: w.team });
			await recordFrames(w.page);
			const cases = [
				["things", "pi.things.things-list"],
				["managed", "pi.things.managed-things-list"],
				["people", "pi.things.share-list"],
				["picker", "pi.things.picker-list"],
				["archived", "pi.things.archived-list"],
			] as const;
			for (const [probe, contract] of cases) {
				await w.probe("other", { next: probe, purpose: "people" });
				// Everything from the list's hold on is held back: nothing answers it, so a follow sent now is the
				// hold's own.
				await gateFrames(w.page, contract);
				await w.page.browser.click("[data-go-next]");
				await gatedFrames(w.page);
				const held = await heldFrames(w.page);
				const hold = held.find((frame) => frame.kind === "hold" && frame.contract === contract);
				assert.ok(hold?.kind === "hold", probe);
				await releaseFrames(w.page);
				await shows(w.page, `a.kind === "ready"`);
				// Its rows came with no `follow` sent for it: the hold named its list.
				const follows = (await sentFrames(w.page)).filter(
					(frame) => frame.kind === "follow" && frame.id === hold.id,
				);
				assert.deepEqual(follows, [], `${probe}: its list travelled in its hold`);
			}
		});
	});

	it("each other hook holds its own list object with its params; a workspace's hold its info and children", async () => {
		await probing(async (w) => {
			const { team } = w;
			const sub = await w.workspace("Sub", team);
			await w.role(w.party, "admin", { workspace: team });
			const m = await w.thing("M", { kind: DocumentKind.name });
			const leo = await w.person("Leo");
			const lemurs = await w.store((s, ctx) => s.makeWorkspaceGroup({ workspace: team, name: "Lemurs" }, ctx));
			const archived = await w.store(async (s, ctx) => {
				const gone = await s.makeWorkspace(
					{ kind: Place.name, workspace: team, name: "C", input: {}, by: BY },
					ctx,
				);
				await s.setArchived({ parent: team, workspace: gone, archived: true }, ctx);
				return gone;
			});
			const leoParty = { kind: "person", person: leo } as const;
			// `alone`: the case's row is its list's only one (a filter not sent would show more).
			const cases: {
				probe: string;
				params: Record<string, string>;
				alone: boolean;
				row: Shown & Readonly<Record<string, unknown>>;
			}[] = [
				// Admin in Team: M is hers to share there, with her ticks on it (ERNDL-1547's row ticks).
				{
					probe: "managed",
					params: {},
					alone: false,
					row: { ...documentRow(m, "M", 1, null, true), ticks: ["read", "write"] },
				},
				{
					probe: "archived",
					params: {},
					alone: true,
					// `archivedAt`: the archive's own value, its time (taken from the row shown).
					row: { workspace: archived, kind: Place.name, name: "C", parent: team, archivedAt: 0 },
				},
				{
					probe: "people",
					params: {},
					alone: false,
					row: {
						...partyRow(leoParty, "Leo"),
						role: "editor",
						extras: [],
						from: null,
						by: { kind: "plugin", plugin: "test.maker" },
						set: "editor",
						rowHere: true,
						opens: true,
						extrasHere: [],
						owner: false,
						elevation: null,
					},
				},
				{
					probe: "picker",
					params: { purpose: "inviteGroup" },
					alone: true,
					row: partyRow({ kind: "group", group: lemurs }, "Lemurs"),
				},
			];
			for (const { probe, params, alone, row } of cases) {
				await w.probe(probe, params);
				await shows(w.page, `a.kind === "ready" && a.rows.length ${alone ? "=== 1" : "> 0"}`);
				const rows = (await answer(w.page)).rows!;
				if (alone) assert.equal(rows.length, 1, probe);
				const found = rows.find((shown) => keyOf(shown) === keyOf(row));
				assert.deepEqual(found, "archivedAt" in row ? { ...row, archivedAt: found?.archivedAt } : row, probe);
			}
			// Team's hold: present, its info's parent Pi's id, Sub among its children, `makes` given.
			await w.probe("children");
			await shows(w.page, `a.kind === "ready" && a.children?.length === 1`);
			const held = await answer(w.page);
			assert.deepEqual(
				[held.info?.present, held.info?.workspace, held.info?.parent, held.makes],
				[true, team, w.pi, "given"],
			);
			assert.deepEqual(
				held.children!.map(({ workspace, name }) => [workspace, name]),
				[[sub, "Sub"]],
			);
		});
	});

	it("useAgentsPicker: a page read now, the newest first, the next at `more`, by name from the query; read anew after a reconnect", async () => {
		await probing(async (w) => {
			const { team } = w;
			await w.role(w.party, "admin", { workspace: team });
			for (let i = 0; i < 60; i += 1) {
				const name = `S${String(i).padStart(2, "0")}`;
				const session = await w.store((s, ctx) =>
					s.makeWorkspace(
						{ kind: ids.kind("roam-test-lists-probe.session"), workspace: team, name, input: {}, by: BY },
						ctx,
					),
				);
				await w.store((s, ctx) =>
					s.setFacts(
						{ row: session, kind: ids.kind("roam-test-lists-probe.session"), touchedAt: ids.epochMs(1000 + i) },
						ctx,
					),
				);
			}
			await w.probe("agents", { requery: "s0" });
			await shows(w.page, `a.kind === "ready" && a.rows.length === 50 && a.moreAfter === true`);
			await shows(w.page, `a.rows[0].name === "S59" && a.rows[1].name === "S58"`);
			await w.page.browser.click("[data-more]");
			await shows(w.page, `a.kind === "ready" && a.rows.length === 60 && a.moreAfter === false`);
			// The page's links drop (as a revoke closes them) and it links again: its first page is read anew.
			const signIn = await w.page.server.host.root(
				async (ctx) =>
					(await (await ctx.get(SignIns, {})).rows.ofPersonByLastUse.page({ person: w.page.as.person }, 10, ctx))
						.items[0]!.signIn,
				context,
			);
			(await w.page.server.host.registry(ServerRuntime, context)).value.closeLinks(signIn);
			await shows(w.page, `a.kind === "ready" && a.rows.length === 50 && a.moreAfter === true`);
			// Another query on the same screen, the picker still mounted: its first page is read.
			await w.page.browser.click("[data-requery]");
			await shows(w.page, `a.kind === "ready" && a.rows.length === 10 && a.rows[1].name === "S01"`);
			await w.probe("agents", { query: "s0" });
			await shows(w.page, `a.kind === "ready" && a.rows.length === 10 && a.rows[0].name === "S00"`);
		});
	});

	it("useLocate: unavailable while the thing is none of the reader's, then its place, live", async () => {
		await probing(async (w) => {
			// Living in a sibling of Team: nowhere on Anna's path.
			const other = ids.workspace(await w.workspace("Other", w.pi));
			const ledger = await w.thing("Ledger", { kind: DocumentKind.name, workspace: other });
			await w.probe("locate", { t: ledger });
			await shows(w.page, `a.kind === "unavailable"`);
			await w.store((s, ctx) => s.move({ workspace: w.team, from: other, thing: ledger }, ctx));
			await shows(w.page, `a.kind === "ready" && a.placement === "here"`);
			const located = await answer(w.page);
			assert.deepEqual(
				located.path!.map(({ workspace }) => workspace),
				[w.pi, w.team],
			);
			assert.equal(located.row!.thing, ledger);
		});
	});

	it("useSelection: rows under its workspace, its window from now, the rows in its hold, paged", async () => {
		await probing(async (w) => {
			const now = Date.now();
			for (let i = 0; i < 60; i += 1) {
				const id = await w.workspace(`W${String(i).padStart(2, "0")}`, w.team);
				// The first 30 touched two hours ago, the last 30 within the hour.
				const at = i < 30 ? now - 2 * 60 * 60 * 1000 : now - 60 * 1000;
				await w.store((s, ctx) =>
					s.setFacts({ row: ids.thing(id), kind: Place.name, touchedAt: ids.epochMs(at) }, ctx),
				);
			}
			// Within the last hour: the 30 touched since, in the first answer.
			await w.recordFrames();
			await w.probe("selection");
			await shows(w.page, `a.kind === "ready" && a.rows.length === 30 && a.moreAfter === false`);
			assert.deepEqual(
				(await answer(w.page)).rows!.map(({ name }) => name),
				Array.from({ length: 30 }, (_, i) => `W${String(30 + i).padStart(2, "0")}`),
			);
			const frames = await sentFrames(w.page);
			const hold = frames.find((frame) => frame.kind === "hold" && frame.contract === "pi.things.selection-list");
			assert.ok(hold?.kind === "hold");
			const params = JSON.parse(hold.params);
			assert.deepEqual(Object.keys(params).sort(), ["screen", "selection", "workspace"]);
			assert.equal(params.workspace, w.team);
			assert.ok(!frames.some((frame) => frame.kind === "follow" && frame.id === hold.id), "its list in its hold");
			assert.ok(!frames.some((frame) => frame.kind === "call"), "no call: the rows came with the hold");
			// Without a window every one (a page of 50), the rest by `more`.
			await w.probe("selection", { all: "" });
			await shows(w.page, `a.kind === "ready" && a.rows.length === 50 && a.moreAfter === true`);
			await w.page.browser.click("[data-more]");
			await shows(w.page, `a.kind === "ready" && a.rows.length === 60 && a.moreAfter === false`);
		});
	});

	// A window's end is a position (Chord's window): a container above every row of a list ordered by place renamed or
	// moved sorts them all past it, and the window is told with no row while more follow.
	for (const change of ["renamed", "moved"] as const) {
		it(`a Selection by place whose rows all left its window (their container ${change}) asks its next page itself`, async () => {
			await probing(async (w) => {
				// Containers of a kind the Selection doesn't list, so only the rows inside them are its rows.
				const container = (name: string) =>
					w.store((s, ctx) =>
						s.makeWorkspace(
							{ kind: ids.kind("roam-test-lists-probe.alpha"), workspace: w.team, name, input: {}, by: BY },
							ctx,
						),
					);
				const aa = await container("Aa");
				const mm = await container("Mm");
				const yy = await container("Yy");
				for (let i = 0; i < 60; i += 1) await w.workspace(`r${String(i).padStart(2, "0")}`, aa);
				for (let i = 0; i < 5; i += 1) await w.workspace(`m${i}`, mm);
				await w.probe("places");
				await shows(w.page, `a.kind === "ready" && a.rows.length === 50 && a.moreAfter === true`);
				assert.ok((await answer(w.page)).rows!.every(({ name }) => name!.startsWith("r")));
				// Aa's rows now sort after Mm's: every row of the window past its end.
				if (change === "renamed") await w.rename(aa, "Zz");
				else await w.store((s, ctx) => s.moveWorkspace({ parent: w.team, workspace: aa, to: yy }, ctx));
				await shows(w.page, `a.kind === "ready" && a.rows.length > 0 && a.rows[0].name === "m0"`);
				assert.equal(
					await w.page.browser.evaluate(`document.body.dataset.sawEmpty === undefined`),
					true,
					"the hook answered an empty window as ready",
				);
			});
		});
	}

	it("a Selection with nothing in it is ready and empty", async () => {
		await probing(async (w) => {
			const none = await w.workspace("Nothing", w.team);
			await w.probe("places", { w: none });
			await shows(w.page, `a.kind === "ready" && a.rows.length === 0 && a.moreAfter === false`);
		});
	});

	it("a page-wide paged list (`screen`) survives a navigation with no new hold; an entry's list is held anew", async () => {
		await probing(async (w) => {
			const { browser } = w.page;
			// The archive list's objects the page held (a hold frame each).
			const made = async () =>
				(await sentHolds(w.page)).filter(({ contract }) => contract === "pi.things.archived-list").length;
			await recordFrames(w.page);
			await w.probe("archived", { screen: "pi.page" });
			await shows(w.page, `a.kind === "ready"`);
			assert.equal(await made(), 1);
			await browser.click("[data-navigate]");
			await browser.wait(`document.querySelector("[data-answer]") === null`);
			await browser.click("[data-go-archived-page]");
			await shows(w.page, `a.kind === "ready"`);
			assert.equal(await made(), 1, "the page's one list, held through useHeld's linger");
			// The same list on an entry's screen: a new entry is a new screen, its list a new object.
			await w.probe("archived");
			await shows(w.page, `a.kind === "ready"`);
			const before = await made();
			await browser.click("[data-navigate]");
			await browser.wait(`document.querySelector("[data-answer]") === null`);
			await browser.click("[data-go-archived]");
			await shows(w.page, `a.kind === "ready"`);
			assert.equal(await made(), before + 1);
		});
	});

	it("useScreenId: the same on Back to an entry, apart across entries", async () => {
		await probing(async (w) => {
			const { browser } = w.page;
			const screen = () => browser.text("[data-screen]");
			await w.probe("none");
			await browser.wait(`document.querySelector("[data-screen]") !== null`);
			const first = await screen();
			await browser.click("[data-navigate]");
			await browser.wait(`location.search === ${JSON.stringify(`?probe=other&w=${w.team}`)}`);
			const second = await screen();
			assert.notEqual(second, first);
			await browser.back();
			await browser.wait(`document.querySelector("[data-screen]").textContent === ${JSON.stringify(first)}`);
			await browser.forward();
			await browser.wait(`document.querySelector("[data-screen]").textContent === ${JSON.stringify(second)}`);
		});
	});

	it("a hold the host refuses (a param outside its schema) is the list's failed state, reported once; the page goes on", async () => {
		await probing(async (w) => {
			await w.probe("picker", { purpose: "nobody" });
			await shows(w.page, `a.kind === "failed"`);
			assert.equal(await w.page.browser.evaluate(`document.querySelector("[data-lists-probe]") !== null`), true);
			// A refusal is the caller's bug: told once, whoever shows it.
			const reported = await eventually(
				() => w.page.browser.errors.slice(),
				(errors) => errors.length > 0,
			);
			assert.equal(reported.length, 1);
			assert.match(reported[0]!, /a hold the host refused/);
			w.page.browser.errors.splice(0);
		});
	});

	it("an agents' query the host refuses (past the wire bound) answers failed, in its words; the page goes on", async () => {
		await probing(async (w) => {
			await w.role(w.party, "admin", { workspace: w.team });
			await w.probe("agents", { query: "x".repeat(QUERY_MAX + 1) });
			await shows(w.page, `a.kind === "failed" && typeof a.error === "string" && a.error !== ""`);
			assert.equal(await w.page.browser.evaluate(`document.querySelector("[data-lists-probe]") !== null`), true);
			assert.deepEqual(w.page.browser.errors, []);
		});
	});

	// Opus's round-1 finding: a replace keeps the screen.
	it("useScreenId: the entry the document loaded on has its own, kept by a replace and a reload", async () => {
		await probing(async (w) => {
			const { browser } = w.page;
			const screen = () => browser.text("[data-screen]");
			await w.probe("none");
			await browser.wait(`document.querySelector("[data-screen]") !== null`);
			const first = await screen();
			assert.notEqual(first, "");
			await browser.click("[data-redirect]");
			await browser.wait(`location.search === ${JSON.stringify(`?probe=replaced&w=${w.team}`)}`);
			assert.equal(await screen(), first);
			await browser.reload();
			await browser.wait(`document.querySelector("[data-screen]")?.textContent === ${JSON.stringify(first)}`);
		});
	});

	// Astra's round-1 probe.
	it("two cold pages of one person page the same paged list apart", async () => {
		await probing(async (w) => {
			const { page } = w;
			for (let i = 0; i < 51; i += 1) {
				const id = await w.workspace(`w${String(i).padStart(2, "0")}`, w.team);
				await w.store((s, ctx) =>
					s.setArchived({ parent: w.team, workspace: ids.workspace(id), archived: true }, ctx),
				);
			}
			await recordFrames(page);
			await w.probe("archived");
			await shows(page, `a.rows?.length === 50`);
			// A second browser, signed in with the first one's token, opening the same address cold.
			const other = await Browser.start();
			try {
				const token = await page.browser.evaluate<string>(
					`localStorage.getItem(${JSON.stringify(SIGN_IN_STORAGE)})`,
				);
				await other.open(`${page.origin}/_pi-roam/signed-in`);
				await other.evaluate(`localStorage.setItem(${JSON.stringify(SIGN_IN_STORAGE)}, ${JSON.stringify(token)})`);
				await recordFrames({ browser: other });
				await other.open(`${page.origin}/w/${w.team}?probe=archived&w=${w.team}`);
				await other.wait(
					`JSON.parse(document.querySelector("[data-answer]")?.textContent || "null")?.rows?.length === 50`,
				);
				// A list object each: one hold of the things list from each page, with params (screens) apart.
				const lists = async (paged: { readonly browser: Browser }) =>
					(await sentHolds(paged)).filter(({ contract }) => contract === "pi.things.archived-list");
				const mine = await lists(page);
				const theirs = await lists({ browser: other });
				assert.deepEqual([mine.length, theirs.length], [1, 1], "a list each");
				assert.notEqual(mine[0]!.params, theirs[0]!.params);
				await page.browser.click("[data-more]");
				await shows(page, `a.rows?.length === 51`);
				assert.equal(
					await other.evaluate<number>(
						`JSON.parse(document.querySelector("[data-answer]").textContent).rows.length`,
					),
					50,
				);
			} finally {
				await other.close();
			}
		});
	});
});
