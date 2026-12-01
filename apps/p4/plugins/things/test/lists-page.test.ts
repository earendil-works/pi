// The list hooks (`lists-page.ts`) and the screen id (`useScreenId`), in a browser over the things fixtures
// (`test/plugins/things-fixtures/`, served as the World will serve them) on the lists probe (`test/plugins/lists-probe/`): each hook's shape
// (denied while not admitted, ready with its rows, `more` with `moreAfter`, a live change of the rows, denied after a
// revoke); the params each hook sends (`of` a kind's name, `from`, `kinds` sorted and joined, `query`, `purpose`);
// `useLocate` denied and ready; a page-wide list (`screen`) kept across navigations with no new hold; the screen id
// the same on Back to an entry and apart across entries, the first entry's its own, kept by a replace and a reload, so
// two cold pages of one person page their lists apart. Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	type Context,
	BACKGROUND_CONTEXT as context,
	type LocateAnswer,
	NotesKind,
	QUERY_MAX,
	type Reference,
	SIGN_IN_STORAGE,
	type ThingListRow,
} from "@earendil-works/p4/v1";
import { BROWSER_SKIP, Browser, DESKTOP, type OpenedPage, openPage } from "@earendil-works/p4/v1/testing";
import { Fixtures } from "../../../test/plugins/things-fixtures/contract.ts";
import { eventually } from "../../../test/until.ts";

const ANNA = { kind: "person", id: "anna", name: "Anna" } as const;
const CALLER = "person:anna";
const PLUGINS = ["test/plugins/things-fixtures", "test/plugins/lists-probe"];

/** A thing row named `name`. */
const thing = (id: string, name: string): ThingListRow => ({
	thing: id,
	kind: NotesKind.name,
	implements: "",
	name,
	sort: name.toLowerCase(),
	view: null,
	from: { kind: "here" },
	hidden: false,
	available: true,
	letIn: true,
	fixed: false,
});

/** A page test on the lists probe as Anna, closed however `fn` ends. */
async function probing(fn: (page: OpenedPage, fixtures: (write: Write) => Promise<unknown>) => Promise<void>) {
	const page = await openPage({ plugins: PLUGINS, leaveOut: ["chrome"], as: ANNA, viewport: DESKTOP }, context);
	const fixtures = (write: Write) =>
		page.server.host.root(async (ctx) => write(await ctx.get(Fixtures, {}), ctx), context);
	try {
		await fn(page, fixtures);
		assert.deepEqual(page.browser.errors, []);
	} finally {
		await page.close(context);
	}
}

/** A test's writes through `Fixtures`. */
type Write = (fixtures: Reference<typeof Fixtures>, ctx: Context) => Promise<unknown>;

/** What the probe shows as its hook's answer. */
async function answer(page: OpenedPage): Promise<{ kind: string; rows?: { thing?: string }[]; moreAfter?: boolean }> {
	return JSON.parse(await page.browser.text("[data-answer]"));
}

/** Waits until the probe's answer passes `done`. */
async function shows(page: OpenedPage, done: string): Promise<void> {
	await page.browser.wait(
		`(() => { const a = JSON.parse(document.querySelector("[data-answer]")?.textContent || "null"); return a !== null && (${done}); })()`,
	);
}

describe("the list hooks", { skip: BROWSER_SKIP }, () => {
	it("useThings: denied until admitted, then its rows, `more`, a live change, denied after a revoke; `of` and `from` sent", async () => {
		await probing(async (page, fixtures) => {
			const params = { workspace: "w", of: NotesKind.name, from: "above" };
			await page.open("/w/w?probe=things&of=notes&from=above");
			await shows(page, `a.kind === "denied"`);
			const rows = Array.from({ length: 60 }, (_, i) => thing(`t${String(i).padStart(2, "0")}`, `Note ${i}`));
			await fixtures(async (f, ctx) => {
				await f.rows({ list: "things.things-list", params, caller: CALLER, rows }, ctx);
				await f.admit({ list: "things.things-list", params, caller: CALLER, admitted: true }, ctx);
			});
			await shows(page, `a.kind === "ready" && a.rows.length === 50 && a.moreAfter === true`);
			await page.browser.click("[data-more]");
			await shows(page, `a.kind === "ready" && a.rows.length === 60 && a.moreAfter === false`);
			await fixtures((f, ctx) =>
				f.rows({ list: "things.things-list", params, caller: CALLER, rows: [thing("a", "Apple"), ...rows] }, ctx),
			);
			await shows(page, `a.kind === "ready" && a.rows[0].thing === "a"`);
			await fixtures((f, ctx) =>
				f.admit({ list: "things.things-list", params, caller: CALLER, admitted: false }, ctx),
			);
			await shows(page, `a.kind === "denied"`);
		});
	});

	it("each other hook holds its own list object with its params", async () => {
		await probing(async (page, fixtures) => {
			const cases: { probe: string; list: string; params: Record<string, string | boolean>; row: unknown }[] = [
				{
					probe: "managed",
					list: "things.managed-things-list",
					params: { workspace: "w", of: "", from: "" },
					row: { ...thing("m", "M"), onlyHere: true },
				},
				{
					probe: "linkable&query=Wish",
					list: "things.linkable-list",
					params: { workspace: "w", of: "", query: "Wish" },
					row: thing("l", "Wish list"),
				},
				{
					probe: "children&kinds=1&archived=1",
					list: "things.children-list",
					params: { workspace: "w", archived: true, kinds: "lists-probe.alpha/lists-probe.beta" },
					row: { workspace: "c", kind: "things.plain", name: "C", sort: "c", archived: { kind: "here" } },
				},
				{
					probe: "roots",
					list: "things.roots-list",
					params: { archived: false },
					row: { workspace: "r", kind: "things.plain", name: "R", sort: "r", archived: { kind: "no" } },
				},
				{
					probe: "people",
					list: "things.people-list",
					params: { workspace: "w" },
					row: {
						party: { kind: "person", person: "leo" },
						key: "person/leo",
						label: "Leo",
						sort: "leo",
						from: { kind: "here" },
						hidden: false,
					},
				},
				{
					probe: "picker&query=le&purpose=inviteGroup",
					list: "things.picker-list",
					params: { workspace: "w", query: "le", purpose: "inviteGroup" },
					row: { party: { kind: "group", group: "kids" }, key: "group/kids", label: "Kids", sort: "kids" },
				},
			];
			for (const { probe, list, params, row } of cases) {
				await fixtures(async (f, ctx) => {
					await f.rows({ list, params, caller: CALLER, rows: [row] }, ctx);
					await f.admit({ list, params, caller: CALLER, admitted: true }, ctx);
				});
				await page.open(`/w/w?probe=${probe}`);
				await shows(page, `a.kind === "ready" && a.rows.length === 1`);
				assert.deepEqual((await answer(page)).rows, [row], probe);
			}
		});
	});

	it("useLocate: denied while unset, then the answer, live", async () => {
		await probing(async (page, fixtures) => {
			await page.open("/w/w?probe=locate");
			await shows(page, `a.kind === "denied"`);
			const located: LocateAnswer = {
				kind: "ready",
				placement: "here",
				path: [],
				row: { ...thing("t", "T"), onlyHere: false },
			};
			await fixtures((f, ctx) =>
				f.locate(
					{
						list: "things.locate",
						params: { workspace: "w", thing: "t", person: "", group: "", under: "" },
						caller: CALLER,
						answer: located,
					},
					ctx,
				),
			);
			await shows(page, `a.kind === "ready" && a.placement === "here"`);
			assert.deepEqual(await answer(page), located);
		});
	});

	it("a page-wide list (`screen`) survives a navigation with no new hold; an entry's list is held anew", async () => {
		await probing(async (page, fixtures) => {
			const { browser } = page;
			const made = async () => {
				let count = 0;
				await fixtures(async (f, ctx) => {
					count = await f.made({ list: "things.roots-list", caller: CALLER }, ctx);
				});
				return count;
			};
			const params = { archived: false };
			await fixtures(async (f, ctx) => {
				await f.rows({ list: "things.roots-list", params, caller: CALLER, rows: [] }, ctx);
				await f.admit({ list: "things.roots-list", params, caller: CALLER, admitted: true }, ctx);
			});
			await page.open("/w/w?probe=roots&screen=p4.page");
			await shows(page, `a.kind === "ready"`);
			assert.equal(await made(), 1);
			await browser.click("[data-navigate]");
			await browser.wait(`document.querySelector("[data-answer]") === null`);
			await browser.click("[data-go-roots-page]");
			await shows(page, `a.kind === "ready"`);
			assert.equal(await made(), 1, "the page's one list, held through useHeld's linger");
			// The same list on an entry's screen: a new entry is a new screen, its list a new object.
			await page.open("/w/w?probe=roots");
			await shows(page, `a.kind === "ready"`);
			const before = await made();
			await browser.click("[data-navigate]");
			await browser.wait(`document.querySelector("[data-answer]") === null`);
			await browser.click("[data-go-roots]");
			await shows(page, `a.kind === "ready"`);
			assert.equal(await made(), before + 1);
		});
	});

	it("useScreenId: the same on Back to an entry, apart across entries", async () => {
		await probing(async (page) => {
			const { browser } = page;
			const screen = () => browser.text("[data-screen]");
			await page.open("/w/w?probe=none");
			await browser.wait(`document.querySelector("[data-screen]") !== null`);
			const first = await screen();
			await browser.click("[data-navigate]");
			await browser.wait(`location.search === "?probe=other"`);
			const second = await screen();
			assert.notEqual(second, first);
			await browser.back();
			await browser.wait(`document.querySelector("[data-screen]").textContent === ${JSON.stringify(first)}`);
			await browser.forward();
			await browser.wait(`document.querySelector("[data-screen]").textContent === ${JSON.stringify(second)}`);
		});
	});

	it("a hold the host refuses (a query past the wire bound) is the list's failed state, reported once; the page goes on", async () => {
		await probing(async (page) => {
			await page.open(`/w/w?probe=linkable&query=${"x".repeat(QUERY_MAX + 1)}`);
			await shows(page, `a.kind === "failed"`);
			assert.equal(await page.browser.evaluate(`document.querySelector("[data-lists-probe]") !== null`), true);
			// A refusal is the caller's bug: told once, whoever shows it.
			const reported = await eventually(
				() => page.browser.errors.slice(),
				(errors) => errors.length > 0,
			);
			assert.equal(reported.length, 1);
			assert.match(reported[0]!, /a hold the host refused/);
			page.browser.errors.splice(0);
		});
	});

	// Opus's round-1 finding: a replace keeps the screen.
	it("useScreenId: the entry the document loaded on has its own, kept by a replace and a reload", async () => {
		await probing(async (page) => {
			const { browser } = page;
			const screen = () => browser.text("[data-screen]");
			await page.open("/w/w?probe=none");
			await browser.wait(`document.querySelector("[data-screen]") !== null`);
			const first = await screen();
			assert.notEqual(first, "");
			await browser.click("[data-redirect]");
			await browser.wait(`location.search === "?probe=replaced"`);
			assert.equal(await screen(), first);
			await browser.reload();
			await browser.wait(`document.querySelector("[data-screen]")?.textContent === ${JSON.stringify(first)}`);
		});
	});

	// Astra's round-1 probe.
	it("two cold pages of one person page the same list apart", async () => {
		await probing(async (page, fixtures) => {
			const list = "things.things-list";
			const params = { workspace: "w", from: "", of: "" };
			const rows = Array.from({ length: 51 }, (_, i) => thing(`t${i}`, `t${i}`));
			await fixtures(async (f, ctx) => {
				await f.rows({ list, params, caller: CALLER, rows }, ctx);
				await f.admit({ list, params, caller: CALLER, admitted: true }, ctx);
			});
			await page.open("/w/w?probe=things");
			await shows(page, `a.rows?.length === 50`);
			// A second browser, signed in with the first one's token, opening the same address cold.
			const other = await Browser.start();
			try {
				const token = await page.browser.evaluate<string>(
					`localStorage.getItem(${JSON.stringify(SIGN_IN_STORAGE)})`,
				);
				await other.open(`${page.origin}/_p4/signed-in`);
				await other.evaluate(`localStorage.setItem(${JSON.stringify(SIGN_IN_STORAGE)}, ${JSON.stringify(token)})`);
				await other.open(`${page.origin}/w/w?probe=things`);
				await other.wait(
					`JSON.parse(document.querySelector("[data-answer]")?.textContent || "null")?.rows?.length === 50`,
				);
				assert.equal(await fixtures((f, ctx) => f.made({ list, caller: CALLER }, ctx)), 2, "a list each");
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
