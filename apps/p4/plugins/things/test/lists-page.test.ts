// The list hooks (`lists-page.ts`) and the screen id (`useScreenId`), in a browser on the lists probe
// (`test/plugins/lists-probe/`), over the real things store and its World: each hook's shape (denied while not
// admitted, ready with its rows, `more` with `moreAfter`, a live change of the rows, denied after a revoke); the params
// each hook sends (`of` a kind's name, `from`, `kinds` sorted and joined, `query`, `purpose`); `useLocate` denied and
// ready, live; a page-wide list (`screen`) kept across navigations with no new hold; the screen id the same on Back to
// an entry and apart across entries, the first entry's its own, kept by a replace and a reload, so two cold pages of
// one person page their lists apart. Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	NotesKind,
	type Party,
	partyKey,
	QUERY_MAX,
	SIGN_IN_STORAGE,
} from "@earendil-works/p4/v1";
import { ServerRuntime, SignIns } from "@earendil-works/p4/v1/server";
import { BROWSER_SKIP, Browser, type OpenedPage } from "@earendil-works/p4/v1/testing";
import { eventually } from "../../../test/until.ts";
import { type PageWorld, pageWorld, recordFrames, sentFrames, sentHolds } from "./page-world.ts";

/** The probe and a second kind (cards) for `of`. */
const PLUGINS = ["test/plugins/lists-probe", "test/plugins/chrome-kinds"];

/** Who writes the cases' rows. */
const BY = { kind: "plugin", plugin: "test" } as const;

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
type Shown = { readonly thing?: string; readonly key?: string; readonly workspace?: string; readonly name?: string };

/** What the probe shows as its hook's answer. */
async function answer(page: OpenedPage): Promise<{
	kind: string;
	rows?: Shown[];
	moreAfter?: boolean;
	placement?: string;
	path?: Shown[];
	row?: Shown;
}> {
	return JSON.parse(await page.browser.text("[data-answer]"));
}

/** Waits until the probe's answer passes `done`. */
async function shows(page: OpenedPage, done: string): Promise<void> {
	await page.browser.wait(
		`(() => { const a = JSON.parse(document.querySelector("[data-answer]")?.textContent || "null"); return a !== null && (${done}); })()`,
	);
}

/** A notes row of the things lists, as a reader let in on it sees it. */
const noteRow = (thing: string, name: string, from: unknown = { kind: "here" }) => ({
	thing,
	kind: NotesKind.name,
	implements: "",
	name,
	sort: name.toLowerCase(),
	view: null,
	from,
	hidden: false,
	available: true,
	letIn: true,
	fixed: false,
});

/** A party's row in the people list and the picker. */
const partyRow = (party: Party, label: string) => ({
	party,
	key: partyKey(party),
	label,
	unnamed: false,
	sort: label.toLowerCase(),
});

describe("the list hooks", { skip: BROWSER_SKIP }, () => {
	it("useThings: denied until admitted, then its rows, `more`, a live change, denied after a revoke; `of` and `from` sent", async () => {
		await probing(async (w) => {
			const other = await w.workspace("Other", w.pi);
			for (let i = 0; i < 60; i += 1) await w.thing(`Note ${String(i).padStart(2, "0")}`, { workspace: w.pi });
			// Neither shows: a card is no note (`of`), a note of Other's own is not from above (`from`).
			await w.thing("Card", { kind: "chrome-kinds.card", workspace: w.pi });
			await w.thing("Here", { workspace: other });
			await w.probe("things", { w: other, of: "notes", from: "above" });
			await shows(w.page, `a.kind === "denied"`);
			await w.putIn(w.party, other);
			await shows(w.page, `a.kind === "ready" && a.rows.length === 50 && a.moreAfter === true`);
			await w.page.browser.click("[data-more]");
			await shows(w.page, `a.kind === "ready" && a.rows.length === 60 && a.moreAfter === false`);
			const names = (await answer(w.page)).rows!.map(({ name }) => name);
			assert.deepEqual(
				names,
				Array.from({ length: 60 }, (_, i) => `Note ${String(i).padStart(2, "0")}`),
			);
			await w.thing("Apple", { workspace: w.pi });
			await shows(w.page, `a.kind === "ready" && a.rows[0].name === "Apple"`);
			await w.takeOut(w.party, other);
			await shows(w.page, `a.kind === "denied"`);
		});
	});

	it("each other hook holds its own list object with its params", async () => {
		await probing(async (w) => {
			const { team } = w;
			const sub = await w.workspace("Sub", team);
			await w.tick(team, "link");
			await w.tick(sub, "link", { workspace: sub });
			await w.tick(team, "managePeople");
			const m = await w.thing("M");
			// Linkable into Sub from Team with the query: the wish list; not the plans.
			const wish = await w.thing("Wish list");
			await w.thing("Plans");
			const leo = await w.person("Leo");
			const lemurs = await w.store((s, ctx) =>
				s.makeWorkspaceGroup({ workspace: team, name: "Lemurs", source: BY }, ctx),
			);
			// An archived child of Team of one of the kinds the probe sends (Alpha), and one of another kind (plain).
			const archived = await w.store(async (s, ctx) => {
				const alpha = await s.makeWorkspace(
					{ kind: "lists-probe.alpha", workspace: team, name: "C", input: {}, by: BY },
					ctx,
				);
				const plain = await s.makeWorkspace(
					{ kind: "things.plain", workspace: team, name: "D", input: {}, by: BY },
					ctx,
				);
				for (const thing of [alpha, plain]) await s.setArchived({ parent: team, thing, archived: true }, ctx);
				return alpha;
			});
			const child = { workspace: archived, kind: "lists-probe.alpha", name: "C", sort: "c" };
			// Anna's one root: Team (she is put in there, not in Pi).
			const root = { workspace: team, kind: "things.plain", name: "Team", sort: "team" };
			const leoParty = { kind: "person", person: leo } as const;
			// `alone`: the case's row is its list's only one (a filter not sent would show more).
			const cases: {
				probe: string;
				params: Record<string, string>;
				alone: boolean;
				row: Shown & Readonly<Record<string, unknown>>;
			}[] = [
				{ probe: "managed", params: {}, alone: false, row: { ...noteRow(m, "M"), onlyHere: true } },
				{
					probe: "linkable",
					params: { w: sub, query: "Wish" },
					alone: true,
					row: noteRow(wish, "Wish list", { kind: "above", workspace: team, name: "Team" }),
				},
				{ probe: "children", params: { kinds: "1", archived: "1" }, alone: true, row: child },
				{ probe: "roots", params: {}, alone: true, row: root },
				{
					probe: "people",
					params: {},
					alone: false,
					row: { ...partyRow(leoParty, "Leo"), from: { kind: "here" }, hidden: false },
				},
				{
					probe: "picker",
					params: { query: "le", purpose: "inviteGroup" },
					alone: true,
					row: { ...partyRow({ kind: "group", group: lemurs }, "Lemurs"), rank: 0 },
				},
			];
			for (const { probe, params, alone, row } of cases) {
				await w.probe(probe, params);
				// A searched list's rows are its search's once it answered: the case's row alone.
				await shows(w.page, `a.kind === "ready" && a.rows.length ${alone ? "=== 1" : "> 0"}`);
				const rows = (await answer(w.page)).rows!;
				if (alone) assert.equal(rows.length, 1, probe);
				const same = (shown: Shown) =>
					shown.thing === row.thing && shown.key === row.key && shown.workspace === row.workspace;
				assert.deepEqual(rows.find(same), row, probe);
			}
		});
	});

	it("usePicker's agents: a page read now, the newest first, the next at `more`, by name from the query", async () => {
		await probing(async (w) => {
			const { team } = w;
			await w.tick(team, "managePeople");
			for (let i = 0; i < 60; i += 1) {
				const name = `S${String(i).padStart(2, "0")}`;
				const session = await w.store((s, ctx) =>
					s.makeWorkspace({ kind: "lists-probe.session", workspace: team, name, input: {}, by: BY }, ctx),
				);
				await w.store((s, ctx) =>
					s.setFacts({ row: session, kind: "lists-probe.session", touchedAt: 1000 + i }, ctx),
				);
			}
			await w.probe("picker", { purpose: "agents" });
			await shows(w.page, `a.kind === "ready" && a.rows.length === 50 && a.moreAfter === true`);
			await shows(w.page, `a.rows[0].label === "S59" && a.rows[1].label === "S58"`);
			await w.page.browser.click("[data-more]");
			await shows(w.page, `a.kind === "ready" && a.rows.length === 60 && a.moreAfter === false`);
			await w.probe("picker", { purpose: "agents", query: "s0" });
			await shows(w.page, `a.kind === "ready" && a.rows.length === 10 && a.rows[0].label === "S00"`);
		});
	});

	it("useLocate: denied while the thing is none of the reader's, then its place, live", async () => {
		await probing(async (w) => {
			const ledger = await w.thing("Ledger", { without: { everyone: "all" } });
			await w.probe("locate", { t: ledger });
			await shows(w.page, `a.kind === "denied"`);
			await w.tick(ledger, "write");
			await shows(w.page, `a.kind === "ready" && a.placement === "here"`);
			const located = await answer(w.page);
			assert.deepEqual(
				located.path!.map(({ workspace }) => workspace),
				[w.team],
			);
			assert.equal(located.row!.thing, ledger);
		});
	});

	it("useSelection: its registered view's rows, `since` and `keep` sent, and sent again when the hold is live anew", async () => {
		await probing(async (w) => {
			const ids: string[] = [];
			for (let i = 0; i < 60; i += 1) ids.push(await w.workspace(`W${String(i).padStart(2, "0")}`, w.team));
			// Since far ahead: only the kept ones, the end of the first page's 50 moved on by `more`.
			const kept = ids.filter((_, i) => i % 2 === 0);
			await w.recordFrames();
			await w.probe("world", { since: String(9_000_000_000_000), keep: kept.join(",") });
			await shows(w.page, `a.kind === "ready" && a.rows.length === 30 && a.moreAfter === false`);
			assert.deepEqual(
				(await answer(w.page)).rows!.map(({ name }) => name),
				Array.from({ length: 30 }, (_, i) => `W${String(2 * i).padStart(2, "0")}`),
			);
			// Without `since` and `keep` every one (a page of 50): what a hold's source has until they are sent.
			await w.probe("world");
			await shows(w.page, `a.kind === "ready" && a.rows.length === 50 && a.moreAfter === true`);
			await w.probe("world", { since: String(9_000_000_000_000), keep: kept.join(",") });
			await shows(w.page, `a.kind === "ready" && a.rows.length === 30`);
			// A reload (the recorder starts over with the new document): its hold sends both again, two calls after it.
			await w.page.browser.reload();
			await shows(w.page, `a.kind === "ready" && a.rows.length === 30`);
			const after = await sentFrames(w.page);
			const held = after.findIndex((frame) => frame.kind === "hold" && frame.contract === "things.selection-list");
			assert.ok(held >= 0);
			assert.ok(after.slice(held).filter((frame) => frame.kind === "call").length >= 2);
			// The page's links dropped (as a revoke does), the same document: its list object and source end on the
			// server (no linger), and the hold live anew sends `since` and `keep` again to the new source.
			const person = w.party.kind === "person" ? w.party.person : "";
			const signIn = await w.page.server.host.root(
				async (ctx) =>
					(await (await ctx.get(SignIns, {})).rows.ofPersonByLastUse.page({ person }, 10, ctx)).items[0]!.id,
				context,
			);
			const dropped = (await sentFrames(w.page)).length;
			(await w.page.server.host.registry(ServerRuntime, context)).value.closeLinks(signIn);
			// The hold made anew, then its two calls after it.
			const since = await eventually(
				async () => {
					const frames = (await sentFrames(w.page)).slice(dropped);
					const at = frames.findIndex(
						(frame) => frame.kind === "hold" && frame.contract === "things.selection-list",
					);
					return at < 0 ? -1 : frames.slice(at).filter((frame) => frame.kind === "call").length;
				},
				(calls) => calls >= 2,
			);
			assert.ok(since >= 2);
			// Only the kept ones, through the end the list kept (its first source's page of 50), then the rest by `more`.
			const odd = JSON.stringify(ids.filter((_, i) => i % 2 === 1));
			await shows(w.page, `a.kind === "ready" && a.rows.every((row) => !${odd}.includes(row.id))`);
			if ((await answer(w.page)).moreAfter === true) await w.page.browser.click("[data-more]");
			await shows(w.page, `a.kind === "ready" && a.rows.length === 30 && a.moreAfter === false`);
		});
	});

	it("a page-wide list (`screen`) survives a navigation with no new hold; an entry's list is held anew", async () => {
		await probing(async (w) => {
			const { browser } = w.page;
			// The roots list objects the page held (a hold frame each).
			const made = async () =>
				(await sentHolds(w.page)).filter(({ contract }) => contract === "things.roots-list").length;
			await recordFrames(w.page);
			await w.probe("roots", { screen: "p4.page" });
			await shows(w.page, `a.kind === "ready"`);
			assert.equal(await made(), 1);
			await browser.click("[data-navigate]");
			await browser.wait(`document.querySelector("[data-answer]") === null`);
			await browser.click("[data-go-roots-page]");
			await shows(w.page, `a.kind === "ready"`);
			assert.equal(await made(), 1, "the page's one list, held through useHeld's linger");
			// The same list on an entry's screen: a new entry is a new screen, its list a new object.
			await w.probe("roots");
			await shows(w.page, `a.kind === "ready"`);
			const before = await made();
			await browser.click("[data-navigate]");
			await browser.wait(`document.querySelector("[data-answer]") === null`);
			await browser.click("[data-go-roots]");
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

	it("a search the host refuses (a query past the wire bound) is reported once; its list stays as it was", async () => {
		await probing(async (w) => {
			await w.probe("linkable", { query: "x".repeat(QUERY_MAX + 1) });
			const reported = await eventually(
				() => w.page.browser.errors.slice(),
				(errors) => errors.length > 0,
			);
			assert.equal(reported.length, 1);
			assert.match(reported[0]!, /a list's search failed/);
			await shows(w.page, `a.kind === "ready"`);
			w.page.browser.errors.splice(0);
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
	it("two cold pages of one person page the same list apart", async () => {
		await probing(async (w) => {
			const { page } = w;
			for (let i = 0; i < 51; i += 1) await w.thing(`t${String(i).padStart(2, "0")}`);
			await recordFrames(page);
			await w.probe("things");
			await shows(page, `a.rows?.length === 50`);
			// A second browser, signed in with the first one's token, opening the same address cold.
			const other = await Browser.start();
			try {
				const token = await page.browser.evaluate<string>(
					`localStorage.getItem(${JSON.stringify(SIGN_IN_STORAGE)})`,
				);
				await other.open(`${page.origin}/_p4/signed-in`);
				await other.evaluate(`localStorage.setItem(${JSON.stringify(SIGN_IN_STORAGE)}, ${JSON.stringify(token)})`);
				await recordFrames({ browser: other });
				await other.open(`${page.origin}/w/${w.team}?probe=things&w=${w.team}`);
				await other.wait(
					`JSON.parse(document.querySelector("[data-answer]")?.textContent || "null")?.rows?.length === 50`,
				);
				// A list object each: one hold of the things list from each page, with params (screens) apart.
				const lists = async (paged: { readonly browser: Browser }) =>
					(await sentHolds(paged)).filter(({ contract }) => contract === "things.things-list");
				const mine = await lists(page);
				const theirs = await lists({ browser: other });
				assert.deepEqual([mine.length, theirs.length], [1, 1], "a list each");
				assert.notEqual(mine[0]!.params, theirs[0]!.params);
				await page.browser.click("[data-more]");
				// The 51 made in Team, and This device from Pi (the environments plugin's one thing).
				await shows(page, `a.rows?.length === 52`);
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
