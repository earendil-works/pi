// Page stand-ins (`/v1/testing/page`, `src/api/v1/testing/page/`): a page's components on a real page host in jsdom
// against a stand-in server the test seeds and changes live. A place's level: its children with their facts and marks,
// live (a fact set, a mark set, a child added, renamed, removed), a place on the person's way inert; a place's `info`
// read by no change of its row's facts, its `activity` by each, and none for an inert place; the person's ticks at a
// place re-admitting the page's hold live (fewer ticks, then none: denied); a place's line and `make` while `makes`
// offers anything, live; a things list along the path, nearest last, by kind and `from`, and the management listing, a
// thing without ticks bare there and out of the things list, back once regranted; a thing held as another kind denied;
// a Selection's rows paged as the real list pages them (50 first, `more`), seeded at `PI_WORKSPACE`, a row aging out
// leaving the others' order and objects (no row renders again, the window's end kept), a row put in front, rows put
// again and again into one place and in batches in front, in the middle and at the end paging in the order set, a
// thing's marks given with it; `Locate`'s path rows and a thing's placement; a mark set through `MyMarks` and a
// preference set from the page, stored and shown; every call recorded once as it is made (a kind's method answered by
// its stand-in or refused, a Selection's `more` with its params), one the test doesn't answer refused; `navigate` and
// `redirect` logged as a push and a replace, a redirect to where the page is writing nothing (an effect's replayed
// correction one replace), the person's Back and Forward, the history's entries; a sheet's open pushing its entry, Back
// closing it; a sheet opened at its mount kept through StrictMode's replay, closed once its component goes for good (a
// parent's opened by its child's mount effect kept too; sheets of components gone in one turn in the order they went,
// before a navigation or a redirect in that turn); the viewport's form following `setViewport`; storage, colour scheme,
// default app and preferences seeded, a preference set; a stand-in of another plugin's component token; a kind's
// stand-in admitted with the thing's ticks and denied once they go; any other contract served by a `StandIn` of the
// test's own; the language followed; a session's worker contract served on its stand-in worker host, a session no
// stand-in names refused; a real built-in page facet (the layout's `PaneLayout`); renders of a `memo` with a comparison
// under its key, also inside another `memo`; every page under StrictMode (a write in render runs twice, a mount's
// effect is replayed, one render counted); a React error in `errors`; the close: no reference lingers, the page, its
// hosts, window and document collectable, the history ended first (no traversal lands while a facet closes, or after),
// no media listener fires in the next page, every closer runs when one throws, and a start that fails closes what it
// opened; the entry's names (`test/entry-points.test.ts` pins the other entries': this one installs a page's window in
// the process that imports it). Run with `node --import @earendil-works/pi-roam/v1/testing/page` (testing.md, "The page,
// stand-ins").

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
	allow,
	constant,
	BACKGROUND_CONTEXT as context,
	contribute,
	DefaultApp,
	defineFacet,
	listOf,
	MyMarks,
	obj,
	ordered,
	PI_WORKSPACE,
	Pi,
	plugin,
	SelectionList,
	type SelectionRow,
	Server,
	str,
	ThingKindsView,
	Translations,
	until,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { AgentConversation } from "@earendil-works/pi-roam/v1/sessions";
import { DESKTOP, ids, PHONE, Place, ROOT_CONVERSATION } from "@earendil-works/pi-roam/v1/testing";
import * as testingPage from "@earendil-works/pi-roam/v1/testing/page";
import {
	type PageStandIns,
	pageStandIns,
	type StandInPlace,
	standIn,
	standInRows,
} from "@earendil-works/pi-roam/v1/testing/page";
import {
	AddThing,
	type ConversationView,
	componentOf,
	navigate,
	redirect,
	useAction,
	useComponent,
	useHeld,
	useLocate,
	useManagedThings,
	useMessages,
	useNarrowViewport,
	useSelection,
	useSheet,
	useThing,
	useThings,
	useWatch,
	useWorkspace,
	plugin as webPlugin,
} from "@earendil-works/pi-roam/v1/web";
import { PaneLayout } from "@earendil-works/pi-roam/v1/web/layout";
import { usePreference } from "@earendil-works/pi-roam/v1/web/preferences";
import { waitFor } from "@testing-library/dom";
import { memo, useEffect } from "react";
import { flushSync } from "react-dom";
import { turn } from "../src/api/v1/testing/page/recorded-window.ts";
import { heldStoreOf } from "../src/api/v1/web/held-store.ts";
import { conversationStandIn } from "./conversation-stand-in.ts";
import { BellKind, Flag, messages, PARTIAL, Places } from "./plugins/hooks-probe/contract.ts";
import { collected } from "./until.ts";

const pi = ids.workspace("pi");
const webshop = ids.workspace("webshop");
const s1 = ids.workspace("s1");
const s2 = ids.workspace("s2");
const bell = ids.thing("bell", BellKind);
const PI = ids.kind("pi.things.pi");
const SESSION = ids.kind("pi.sessions.session");
const PROJECT = ids.kind("pi.coding.project");

/** A notice, a row of the test's own contract. */
const Notice = obj({ id: str(), text: str() });

/** The notices' order: by id. */
const NoticeOrder = ordered(Notice, { key: ["id"] });

/** A contract no stand-in of the base serves: the server's notices, a list. */
const Notices = plugin("test.stand-in-notices").remote("notices", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: { list: listOf(Notice) },
});

/** What a notices' reader reads: the list. */
const NOTICES = ["list"] as const;

/** Pi (a bell from above) > webshop (a project, a second bell) > Deploy fix (working). */
const TREE: StandInPlace = {
	workspace: pi,
	kind: PI,
	name: "Root",
	things: [{ thing: ids.thing("pi-bell"), kind: BellKind.name, name: "Pi's bell", ticks: ["hear"] }],
	children: [
		{
			workspace: webshop,
			kind: PROJECT,
			name: "webshop",
			things: [{ thing: bell, kind: BellKind.name, name: "Bell", ticks: ["hear", "pull"] }],
			children: [{ workspace: s1, kind: SESSION, name: "Deploy fix", facts: { attention: "working" } }],
		},
	],
};

/** A place's level: its children by name with their attention, the person's ticks there as `data-ticks`. */
function Level({ workspace }: { readonly workspace: WorkspaceId }) {
	const held = useWorkspace(workspace, CHILDREN);
	if (held.kind !== "ready") return <p>{held.kind}</p>;
	return (
		<div data-ticks={grantedOf(held.held).join(" ")}>
			{held.held.data.children.rows.map((row) => (
				<p key={row.workspace}>
					{row.name}: {row.presence.kind === "present" ? row.presence.attention : "inert"}
					{row.presence.kind === "present" && row.presence.marks.seen === true ? " (seen)" : ""}
				</p>
			))}
		</div>
	);
}

/** What the level reads: the level below. */
const CHILDREN = ["children"] as const;

/** The names a snapshot's grant gives, sorted: each granted tick and the members its snapshot adds to the plain ones. */
function grantedOf(held: { readonly can: object; readonly plain: object }): readonly string[] {
	const plain = new Set(Object.keys(held.plain));
	const names = new Set<string>();
	for (const [tick, access] of Object.entries(held.can)) {
		names.add(tick);
		for (const member of Object.keys(access as object)) if (!plain.has(member)) names.add(member);
	}
	return [...names].sort();
}

/** The ticks the level's hold is granted, once drawn. */
async function ticksShown(): Promise<readonly string[]> {
	// An element is never an assertion's operand: a failed one would print the whole of jsdom's node.
	const ticks = await waitFor(() => {
		const found = document.querySelector("[data-ticks]")?.getAttribute("data-ticks");
		assert.ok(found !== undefined && found !== null, "the level is drawn");
		return found;
	});
	return ticks.split(" ");
}

describe("page stand-ins: a place's level", () => {
	let page: PageStandIns | undefined;
	afterEach(() => page?.close(context));

	it("shows the children with their facts and marks, live", async () => {
		page = await pageStandIns({ tree: TREE }, context);
		page.render(<Level workspace={webshop} />);
		await page.screen.findByText("Deploy fix: working");
		page.behavior.setFacts(s1, { attention: "none" });
		await page.screen.findByText("Deploy fix: none");
		page.behavior.setMark(s1, "seen", true);
		await page.screen.findByText("Deploy fix: none (seen)");
		page.behavior.addChild(webshop, { workspace: s2, kind: SESSION, name: "Checkout" });
		await page.screen.findByText("Checkout: none");
		page.behavior.rename(s2, "Checkout bug");
		await page.screen.findByText("Checkout bug: none");
		page.behavior.removeChild(s2);
		await waitFor(() => assert.ok(page!.screen.queryByText("Checkout bug: none") === null));
		assert.deepEqual(page.errors, []);
	});

	it("re-admits the page's hold as the person's ticks change, and denies it once they have none", async () => {
		page = await pageStandIns({ tree: TREE }, context);
		page.render(<Level workspace={webshop} />);
		assert.ok((await ticksShown()).includes("setRole"), "every tick at first, as at Pi");
		page.behavior.setTicks(webshop, ["rename"]);
		await waitFor(() =>
			assert.equal(
				document.querySelector("[data-ticks]")?.getAttribute("data-ticks"),
				"activity makes present rename renameThing setName setOpensWith setView",
			),
		);
		page.behavior.setTicks(webshop, "none");
		await page.screen.findByText("unavailable");
		assert.deepEqual(page.errors, []);
	});

	it("shows a place on the person's way as inert", async () => {
		const [shop] = TREE.children!;
		page = await pageStandIns(
			{
				tree: {
					...TREE,
					ticks: "inert",
					children: [{ ...shop!, ticks: "inert", children: [{ ...shop!.children![0]!, ticks: [] }] }],
				},
			},
			context,
		);
		page.render(<Level workspace={webshop} />);
		await page.screen.findByText("Deploy fix: working");
		assert.deepEqual(await ticksShown(), [""]);
		assert.deepEqual(page.errors, []);
	});

	it("renders a reader of a place's `info` for none of its row's facts, a reader of its `activity` for each", async () => {
		page = await pageStandIns({ tree: TREE }, context);
		page.render(
			<>
				<PlaceName workspace={s1} />
				<PlaceFacts workspace={s1} />
			</>,
		);
		await page.screen.findByText("Deploy fix");
		await page.screen.findByText("working at 0");
		page.rendered("PlaceName");
		page.rendered("PlaceFacts");
		page.behavior.setFacts(s1, { attention: "none" });
		await page.screen.findByText("none at 0");
		page.behavior.setFacts(s1, { touchedAt: ids.epochMs(1000) });
		await page.screen.findByText("none at 1000");
		page.behavior.setFacts(s1, { attention: "needs-you" });
		await page.screen.findByText("needs-you at 1000");
		assert.deepEqual([page.rendered("PlaceName").length, page.rendered("PlaceFacts").length], [0, 3]);
		assert.deepEqual(page.errors, []);
	});

	it("gives a place on the person's way, inert, no row facts", async () => {
		const [shop] = TREE.children!;
		page = await pageStandIns({ tree: { ...TREE, children: [{ ...shop!, ticks: "inert" }] } }, context);
		page.render(<PlaceFacts workspace={webshop} />);
		await page.screen.findByText("unavailable");
		assert.deepEqual(page.errors, []);
	});
});

/** A place's name (`info` alone). */
function PlaceName({ workspace }: { readonly workspace: WorkspaceId }) {
	const held = useWorkspace(workspace, INFO);
	return <p>{held.kind === "ready" ? held.held.data.info.name : held.kind}</p>;
}

const INFO = ["info"] as const;

/** A place's row facts (`activity` alone): what it asks of its viewers, and when it was last touched. */
function PlaceFacts({ workspace }: { readonly workspace: WorkspaceId }) {
	const held = useWorkspace(workspace, ACTIVITY);
	if (held.kind !== "ready") return <p>{held.kind}</p>;
	const { attention, touchedAt } = held.held.data.activity;
	return <p>{`${attention} at ${touchedAt}`}</p>;
}

const ACTIVITY = ["activity"] as const;

/** The things at a place, nearest last: each name, where it comes from, and its ticks. */
function Things({ workspace, from }: { readonly workspace: WorkspaceId; readonly from?: "here" | "above" }) {
	const things = useThings(workspace, from === undefined ? { kind: BellKind } : { kind: BellKind, from });
	if (things.kind !== "ready") return <p>{things.kind}</p>;
	return (
		<ul>
			{things.rows.map((row) => (
				<li key={row.thing}>
					{row.name} from {row.from ?? "here"} at {row.level}: {row.ticks.join(" ")}
				</li>
			))}
		</ul>
	);
}

describe("page stand-ins: lists", () => {
	let page: PageStandIns | undefined;
	afterEach(() => page?.close(context));

	it("lists the things along the path, nearest last, by `from`", async () => {
		page = await pageStandIns({ tree: TREE }, context);
		page.render(
			<>
				<Things workspace={webshop} />
				<Things workspace={webshop} from="here" />
			</>,
		);
		await waitFor(() =>
			assert.deepEqual(
				[...document.querySelectorAll("li")].map((li) => li.textContent),
				["Pi's bell from pi at 0: hear", "Bell from here at 1: hear pull", "Bell from here at 1: hear pull"],
			),
		);
		assert.deepEqual(page.errors, []);
	});

	it("pages a Selection's rows as the real list does, and a row ages out", async () => {
		const sessions = Array.from({ length: 60 }, (_, at) => ({
			workspace: ids.workspace(`s${at}`),
			kind: SESSION,
			name: `session ${at}`,
		}));
		page = await pageStandIns(
			{
				tree: { workspace: pi, kind: PI, name: "Root", children: sessions },
				selections: [{ selection: Places, workspace: pi, rows: sessions.map(({ workspace }) => workspace) }],
			},
			context,
		);
		function Selected() {
			const rows = useSelection(Places, { workspace: pi });
			if (rows.kind !== "ready") return <p>{rows.kind}</p>;
			return (
				<div data-rows={rows.rows.length}>
					{rows.rows[0]?.name}
					{rows.moreAfter ? (
						<button type="button" onClick={() => void rows.more(context)}>
							More
						</button>
					) : null}
				</div>
			);
		}
		page.render(<Selected />);
		await page.screen.findByText("More");
		assert.equal(document.querySelector("[data-rows]")?.getAttribute("data-rows"), "50");
		await page.user.click(page.screen.getByText("More"));
		await waitFor(() => assert.equal(document.querySelector("[data-rows]")?.getAttribute("data-rows"), "60"));
		assert.ok(page.screen.queryByText("More") === null);
		page.behavior.setRows(
			Places,
			pi,
			sessions.slice(1).map(({ workspace }) => workspace),
		);
		await page.screen.findByText("session 1");
		assert.deepEqual(page.errors, []);
	});

	it("locates a place and a thing: the path rows and its placement", async () => {
		page = await pageStandIns({ tree: TREE }, context);
		function Located() {
			const place = useLocate({ kind: "workspace", workspace: s1 });
			const thing = useLocate({ kind: "thing", workspace: s1, thing: bell });
			const gone = useLocate({ kind: "thing", workspace: s1, thing: ids.thing("gone") });
			if (place.kind !== "ready" || thing.kind !== "ready") return null;
			return (
				<p>
					{place.path.map((row) => row.name).join(" > ")}; {thing.placement} {gone.kind}
				</p>
			);
		}
		page.render(<Located />);
		await page.screen.findByText("Root > webshop > Deploy fix; above unavailable");
		assert.deepEqual(page.errors, []);
	});
});

describe("page stand-ins: calls", () => {
	let page: PageStandIns | undefined;
	afterEach(() => page?.close(context));

	it("stores the page's mark and preference, logs each call, refuses one the test does not answer", async () => {
		page = await pageStandIns(
			{
				tree: TREE,
				answers: ({ method }) => (method === "setName" ? null : undefined),
			},
			context,
		);
		function Acts() {
			const marks = useHeld(MyMarks, {}, NO_READ);
			const [flag, setFlag] = usePreference(Flag);
			const held = useWorkspace(webshop, NO_READ);
			const action = useAction();
			if (marks.kind !== "ready" || held.kind !== "ready") return null;
			const { can } = held.held;
			return (
				<>
					<p>flag {String(flag)}</p>
					<button
						type="button"
						onClick={() =>
							action.run((ctx) =>
								marks.held.plain.set({ workspace: webshop, row: s1, mark: "seen", value: true }, ctx),
							)
						}
					>
						Mark
					</button>
					<button type="button" onClick={() => action.run((ctx) => setFlag(true, ctx))}>
						Flag
					</button>
					<button type="button" onClick={() => action.run((ctx) => can.rename!.setName({ name: "shop" }, ctx))}>
						Rename
					</button>
					<button type="button" onClick={() => action.run((ctx) => can.move!.removeThing({ thing: bell }, ctx))}>
						Remove
					</button>
					<p>{action.error ?? "no error"}</p>
				</>
			);
		}
		page.render(
			<>
				<Acts />
				<Level workspace={webshop} />
			</>,
		);
		await page.user.click(await page.screen.findByText("Mark"));
		await page.screen.findByText("Deploy fix: working (seen)");
		await page.user.click(page.screen.getByText("Flag"));
		await page.screen.findByText("flag true");
		await page.user.click(page.screen.getByText("Rename"));
		await page.user.click(page.screen.getByText("Remove"));
		// The removal has no answer: refused, its error shown.
		await waitFor(() => assert.ok(page!.screen.queryByText("no error") === null));
		assert.deepEqual(
			page.log.calls.map(({ contract, method }) => `${contract}.${method}`),
			[
				"pi.things.my-marks.set",
				"pi.preferences.mine.set",
				"pi.things.workspace.setName",
				"pi.things.workspace.removeThing",
			],
		);
		assert.deepEqual(page.log.calls[2]!.args, { name: "shop" });
	});
});

describe("page stand-ins: the address and sheets", () => {
	let page: PageStandIns | undefined;
	afterEach(() => page?.close(context));

	it("logs a navigation as a push, a redirect as a replace; Back lands on the entry before", async () => {
		page = await pageStandIns({ tree: TREE, address: `/w/${pi}` }, context);
		page.render(<Level workspace={pi} />);
		navigate(`/w/${pi}/${webshop}`);
		redirect(`/w/${pi}/${webshop}?app=pi.coding.app`);
		assert.deepEqual(page.log.moves.slice(-2), [
			{ kind: "push", to: `/w/${pi}/${webshop}` },
			{ kind: "replace", to: `/w/${pi}/${webshop}?app=pi.coding.app` },
		]);
		assert.equal(location.pathname + location.search, `/w/${pi}/${webshop}?app=pi.coding.app`);
		page.back();
		assert.equal(location.pathname, `/w/${pi}`);
		assert.deepEqual(page.errors, []);
	});

	it("writes nothing for a redirect to where the page is: an effect correcting the address, replayed, logs one replace", async () => {
		page = await pageStandIns({ tree: TREE, address: `/w/${pi}` }, context);
		const before = page.log.moves.length;
		function Corrects() {
			useEffect(() => redirect(`/w/${pi}/${webshop}`), []);
			return <p>corrects</p>;
		}
		page.render(<Corrects />);
		await page.screen.findByText("corrects");
		await waitFor(() => assert.equal(location.pathname, `/w/${pi}/${webshop}`));
		redirect(`/w/${pi}/${webshop}`);
		assert.deepEqual(
			page.log.moves.slice(before),
			[{ kind: "replace", to: `/w/${pi}/${webshop}` }],
			"the correction written once",
		);
		assert.deepEqual(page.errors, []);
	});

	it("pushes a sheet's entry at its open, and the person's Back closes it", async () => {
		page = await pageStandIns({ tree: TREE }, context);
		function Sheeted() {
			const sheet = useSheet();
			return (
				<>
					<button type="button" onClick={() => sheet.open("help")}>
						Help
					</button>
					{sheet.isOpen("help") ? <p>the help sheet</p> : null}
				</>
			);
		}
		page.render(<Sheeted />);
		const before = page.log.moves.length;
		await page.user.click(await page.screen.findByText("Help"));
		await page.screen.findByText("the help sheet");
		assert.deepEqual(
			page.log.moves.slice(before).map(({ kind }) => kind),
			["push"],
		);
		page.back();
		await waitFor(() => assert.ok(page!.screen.queryByText("the help sheet") === null));
		assert.deepEqual(page.errors, []);
	});

	it("keeps a sheet opened at its mount through StrictMode's replay: one push; gone for good, one traverse back", async () => {
		page = await pageStandIns({ tree: TREE }, context);
		const ended: string[] = [];
		const before = page.log.moves.length;
		page.render(<MountedSheet ended={ended} name="a" />);
		await page.screen.findByText("a open");
		assert.deepEqual(ended, [], "the replay ended nothing");
		assert.deepEqual(kinds(page, before), ["push"], "one push");
		flushSync(() => page!.render(<p>gone</p>));
		// Released within the turn, no timer: its opener told by the next task.
		await Promise.resolve();
		assert.deepEqual(ended, ["a"], "told once, within the turn");
		await waitFor(() => assert.deepEqual(kinds(page!, before), ["push", "traverse"]));
		assert.deepEqual(ended, ["a"]);
		assert.deepEqual(page.errors, []);
	});

	// Astra, §5.9 milestone 1: under a root StrictMode, the replayed child's open came before its parent kept its sheets.
	it("opens a parent's sheet from its child's mount effect through StrictMode's replay", async () => {
		page = await pageStandIns({ tree: TREE }, context);
		let opens = 0;
		function Child({ open }: { readonly open: (id: string) => void }) {
			useEffect(() => {
				opens += 1;
				open("child");
			}, [open]);
			return null;
		}
		function Parent() {
			const sheet = useSheet();
			return (
				<>
					<Child open={sheet.open} />
					{sheet.isOpen("child") ? <p>the child's sheet</p> : null}
				</>
			);
		}
		page.render(<Parent />);
		await page.screen.findByText("the child's sheet");
		assert.equal(opens, 2, "the child's effect ran and was replayed");
		await new Promise((turn) => setTimeout(turn, 0));
		assert.ok(page.screen.queryByText("the child's sheet") !== null, "still open after the turn");
		assert.deepEqual(page.errors, []);
	});

	it("closes the sheets of components gone in one turn in the order they went", async () => {
		page = await pageStandIns({ tree: TREE }, context);
		const ended: string[] = [];
		page.render([<MountedSheet ended={ended} key="a" name="a" />]);
		await page.screen.findByText("a open");
		const before = page.log.moves.length;
		// b's sheet opens above a's, b's component before a's: b goes first.
		page.render([<MountedSheet ended={ended} key="b" name="b" />, <MountedSheet ended={ended} key="a" name="a" />]);
		await page.screen.findByText("b open");
		flushSync(() => page!.render(<p>gone</p>));
		await waitFor(() => assert.deepEqual(kinds(page!, before), ["traverse"]));
		assert.deepEqual(ended, ["b", "a"], "released in the order they went");
		assert.deepEqual(page.errors, []);
	});

	for (const move of ["navigate", "redirect"] as const) {
		it(`closes a sheet whose component went before a ${move} in the same turn: its traverse back lands first`, async () => {
			page = await pageStandIns({ tree: TREE, address: `/w/${pi}` }, context);
			const ended: string[] = [];
			page.render(<MountedSheet ended={ended} name="a" />);
			await page.screen.findByText("a open");
			const before = page.log.moves.length;
			flushSync(() => page!.render(<p>gone</p>));
			(move === "navigate" ? navigate : redirect)(`/w/${pi}/${webshop}`);
			await waitFor(() =>
				assert.deepEqual(
					kinds(page!, before),
					["traverse", move === "navigate" ? "push" : "replace"],
					"the traverse back, then the move",
				),
			);
			assert.equal(location.pathname, `/w/${pi}/${webshop}`);
			assert.deepEqual(ended, ["a"]);
			assert.deepEqual(page.errors, []);
		});
	}

	it("draws the viewport's form, following it across", async () => {
		page = await pageStandIns({ tree: TREE, viewport: PHONE }, context);
		function Form() {
			return <p>{useNarrowViewport() ? "phone" : "desktop"}</p>;
		}
		page.render(<Form />);
		await page.screen.findByText("phone");
		page.behavior.setViewport(DESKTOP);
		await page.screen.findByText("desktop");
		assert.deepEqual(page.errors, []);
	});
});

/** The probe's partial catalogs, as its page facet contributes them. */
const translations = defineFacet((_host, self) =>
	self.contribute(Translations, [...messages.translations, ...PARTIAL]),
);

/** A token of a plugin of the test's own, which the page stand-in's `components` stands in for. */
const Badge = webPlugin("acme.stand-ins").component<{ readonly label: string }>("badge");

describe("page stand-ins: components, kinds, languages", () => {
	let page: PageStandIns | undefined;
	afterEach(() => page?.close(context));

	it("draws a stand-in of another plugin's component token, and the real one of a built-in it loads", async () => {
		page = await pageStandIns(
			{
				tree: TREE,
				components: [componentOf(Badge, ({ label }) => <b>badge {label}</b>)],
				builtIns: ["layout"],
			},
			context,
		);
		function Placed() {
			const Layout = useComponent(PaneLayout);
			return (
				<>
					<Badge label="one" />
					<p>{Layout === undefined ? "no layout" : "the layout's"}</p>
				</>
			);
		}
		page.render(<Placed />);
		await page.screen.findByText("badge one");
		await page.screen.findByText("the layout's");
		assert.deepEqual(page.errors, []);
	});

	it("serves a kind's stand-in with the thing's ticks, live, and denies it once they go", async () => {
		page = await pageStandIns(
			{
				tree: TREE,
				serve: [
					standIn(BellKind, ({ self }) => ({
						rings: () => self.derive([], () => 3),
						rang: () => self.events(),
						ring: async () => 4,
					})),
				],
			},
			context,
		);
		function Bell() {
			const held = useThing(BellKind, webshop, bell, NAME);
			const rings = useWatch(held.kind === "ready" ? held.held.can.hear?.rings : undefined);
			if (held.kind !== "ready") return <p>{held.kind}</p>;
			return (
				<p>
					{held.held.data.name} rings {rings}, {held.held.can.pull === undefined ? "no pull" : "pull"}
				</p>
			);
		}
		page.render(<Bell />);
		await page.screen.findByText("Bell rings 3, pull");
		page.behavior.setTicks(bell, ["hear"]);
		await page.screen.findByText("Bell rings 3, no pull");
		page.behavior.rename(bell, "Big bell");
		await page.screen.findByText("Big bell rings 3, no pull");
		page.behavior.setTicks(bell, []);
		await page.screen.findByText("unavailable");
		assert.deepEqual(page.errors, []);
	});

	it("names in ThingKindsView the kinds the test gives, as the server registers them, and an add sheet offers them", async () => {
		page = await pageStandIns(
			{
				tree: { ...TREE, makes: [BellKind.name] },
				// The add sheet's registries (the kinds' pages) are the things plugin's page facet's.
				builtIns: ["things"],
				kinds: [BellKind],
				workspaceKinds: [Place],
			},
			context,
		);
		const KINDS = ["kinds", "workspaceKinds"] as const;
		function Kinds() {
			const view = useHeld(ThingKindsView, {}, KINDS);
			if (view.kind !== "ready") return <p>{view.kind}</p>;
			const bellView = view.held.data.kinds[BellKind.name];
			const place = view.held.data.workspaceKinds[Place.name];
			return (
				<p data-kinds="">
					{[
						Object.keys(view.held.data.kinds).join(","),
						bellView?.ticks.map((tick) => `${tick.name}:${tick.gives.join("+")}`).join(" "),
						`override ${bellView?.override}`,
						`served ${bellView?.served.map((each) => each.version).join(",")}`,
						`${Object.keys(view.held.data.workspaceKinds).join(",")}: ${place?.name} leaf ${place?.leaf}`,
					].join("; ")}
				</p>
			);
		}
		page.render(
			<>
				<Kinds />
				<AddThing onAdded={() => {}} onClose={() => {}} workspace={TREE.workspace} />
			</>,
		);
		await waitFor(() =>
			assert.equal(
				document.querySelector("[data-kinds]")?.textContent,
				`${BellKind.name}; hear:rang+rings pull:ring; override false; served 1; ${Pi.name},${Place.name}: ${Place.name} leaf false`,
				"the kinds named, viewed as the server views them",
			),
		);
		await waitFor(() =>
			assert.ok(
				document.querySelector(`[data-things-make="${BellKind.name}"]`) !== null,
				"the add sheet offers the kind",
			),
		);
		assert.deepEqual(page.errors, []);
	});

	it("follows the language the test gives, from the catalogs the page's facets contribute", async () => {
		page = await pageStandIns(
			{
				tree: TREE,
				language: "de",
				facets: [{ name: "hooks-probe-texts", facet: translations }],
			},
			context,
		);
		function Text() {
			return <p>{useMessages(messages).t("chain1")}</p>;
		}
		page.render(<Text />);
		await page.screen.findByText("eins");
		page.behavior.setLanguage("en");
		await page.screen.findByText("one");
		assert.deepEqual(page.errors, []);
	});

	it("records a component's error", async () => {
		page = await pageStandIns({ tree: TREE, expectErrors: "the component throws" }, context);
		function Broken(): never {
			throw new Error("broken on purpose");
		}
		page.render(<Broken />);
		await waitFor(() => assert.ok(page!.errors.some((error) => String(error).includes("broken on purpose"))));
	});
});

describe("page stand-ins: seeds and setters", () => {
	let page: PageStandIns | undefined;
	afterEach(() => page?.close(context));

	// D1127: tests made a hold fail by patching the page's host; the stand-ins' own knob replaces that.
	it("fails the page's holds of a contract with the test's words, the report no error, until cleared", async () => {
		page = await pageStandIns({}, context);
		const read = ["kinds"] as const;
		function Kinds() {
			const hold = useHeld(ThingKindsView, {}, read);
			// Its kinds read where it is drawn, so the read is used.
			if (hold.kind === "ready") return <p data-kinds={Object.keys(hold.held.data.kinds).length}>ready</p>;
			return <p>{hold.kind === "failed" ? `failed: ${hold.error}` : hold.kind}</p>;
		}
		page.behavior.failHolds(ThingKindsView, "The kinds are down.");
		page.render(<Kinds key="first" />);
		await page.screen.findByText("failed: The kinds are down.");
		page.behavior.failHolds(ThingKindsView, null);
		page.render(<Kinds key="again" />);
		await page.screen.findByText("ready");
		assert.equal(page.errors.length, 0, "the failure asked for is no error of the page");
	});

	it("seeds the storage, the colour scheme, the default app and a preference; setters change them live", async () => {
		page = await pageStandIns(
			{
				tree: TREE,
				storage: { grid: "stored" },
				colorScheme: "dark",
				defaultApp: ids.view("pi.coding.app"),
				preferences: [[Flag, true]],
			},
			context,
		);
		function Seeded() {
			const held = useHeld(DefaultApp, {}, APP);
			const app = held.kind === "ready" ? held.held.data.app : undefined;
			const [flag] = usePreference(Flag);
			return (
				<p>
					{localStorage.getItem("grid")} {matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"}{" "}
					{app ?? "none"} {String(flag)}
				</p>
			);
		}
		page.render(<Seeded />);
		await page.screen.findByText("stored dark pi.coding.app true");
		page.behavior.setPreference(Flag, false);
		await page.screen.findByText("stored dark pi.coding.app false");
		assert.deepEqual(page.errors, []);
	});

	it("tells a place's line and what may be made there, live, sorted as the server sorts it: `make` while `makes` offers anything", async () => {
		const [shop] = TREE.children!;
		// Given in no order; `Makes` is sorted.
		const place = ids.kind("a-test.place");
		page = await pageStandIns(
			{
				tree: {
					...TREE,
					children: [
						{
							...shop!,
							opensWith: { kind: "app", app: ids.view("pi.coding.app") },
							private: true,
							showsThings: false,
							makes: [BellKind.name, place],
						},
					],
				},
			},
			context,
		);
		function Line() {
			const held = useWorkspace(webshop, INFO_MAKES);
			if (held.kind !== "ready") return null;
			const { info, makes } = held.held.data;
			if (info.present !== true) return null;
			return (
				<p>
					{info.opensWith?.kind} {String(info.private)} {String(info.showsThings)} {makes.join()}{" "}
					{held.held.can.make === undefined ? "no make" : "make"}
				</p>
			);
		}
		page.render(<Line />);
		await page.screen.findByText(`app true false ${place},${BellKind.name} make`);
		page.behavior.setMakes(webshop, [BellKind.name]);
		await page.screen.findByText(`app true false ${BellKind.name} make`);
		page.behavior.setMakes(webshop, [BellKind.name, place]);
		await page.screen.findByText(`app true false ${place},${BellKind.name} make`);
		page.behavior.setMakes(webshop, []);
		await page.screen.findByText("app true false no make");
		assert.deepEqual(page.errors, []);
	});

	it("sets a place's things: the things list and the management listing follow, a thing without ticks bare", async () => {
		page = await pageStandIns({ tree: TREE }, context);
		function Listed() {
			const things = useThings(webshop, { from: "here" });
			const managed = useManagedThings(webshop, { from: "here" });
			if (things.kind !== "ready" || managed.kind !== "ready") return null;
			return (
				<p>
					{things.rows.map((row) => row.name).join()};{" "}
					{managed.rows.map((row) => `${row.name} ${row.letIn ? "in" : "bare"}`).join()}
				</p>
			);
		}
		page.render(<Listed />);
		await page.screen.findByText("Bell; Bell in");
		page.behavior.setThings(webshop, [
			{ thing: bell, kind: BellKind.name, name: "Bell", ticks: ["hear"] },
			{ thing: ids.thing("gong"), kind: BellKind.name, name: "Gong" },
		]);
		await page.screen.findByText("Bell; Bell in,Gong bare");
		assert.deepEqual(page.errors, []);
	});

	it("records the history: Back and Forward, its entries' addresses and the current one", async () => {
		page = await pageStandIns({ tree: TREE, address: `/w/${pi}` }, context);
		navigate(`/w/${pi}/${webshop}`);
		page.back();
		assert.equal(page.history.url, `/w/${pi}`);
		page.forward();
		assert.equal(page.history.url, `/w/${pi}/${webshop}`);
		assert.equal(page.history.index, 1);
		assert.deepEqual(page.history.urls(), [`/w/${pi}`, `/w/${pi}/${webshop}`]);
		// The person's own Back and Forward are not the page's moves: the log has the page's start and its push.
		assert.deepEqual(page.log.moves, [
			{ kind: "replace", to: `/w/${pi}` },
			{ kind: "push", to: `/w/${pi}/${webshop}` },
		]);
	});
});

/** The bell's stand-in: Hear's count and event, Pull's ring answering 4. */
const BELL = standIn(BellKind, ({ self }) => ({
	rings: () => self.derive([], () => 1),
	rang: () => self.events(),
	ring: async () => 4,
}));

describe("page stand-ins: a thing's grant", () => {
	let page: PageStandIns | undefined;
	afterEach(() => page?.close(context));

	it("a thing losing its ticks leaves the things list, is bare in the management listing, and comes back", async () => {
		page = await pageStandIns({ tree: TREE, serve: [BELL] }, context);
		function Bell() {
			const held = useThing(BellKind, webshop, bell, NO_READ);
			const list = useThings(webshop, { from: "here" });
			const managed = useManagedThings(webshop, { from: "here" });
			if (list.kind !== "ready" || managed.kind !== "ready") return null;
			const [row] = managed.rows;
			return (
				<p>
					{held.kind} {list.rows.length} {String(row?.letIn)} {row?.ticks.length}
				</p>
			);
		}
		page.render(<Bell />);
		await page.screen.findByText("ready 1 true 2");
		page.behavior.setTicks(bell, []);
		await page.screen.findByText("unavailable 0 false 0");
		page.behavior.setTicks(bell, ["hear"]);
		await page.screen.findByText("ready 1 true 1");
		assert.deepEqual(page.errors, []);
	});

	it("denies a thing held as another kind, its tick names alike; a kind set back admits it", async () => {
		const doorbell = ids.kind("other.bells.doorbell");
		const at = (kind: typeof doorbell) => [{ thing: bell, kind, name: "Bell", ticks: ["hear"] }];
		page = await pageStandIns(
			{ tree: { ...TREE, children: [{ ...TREE.children![0]!, things: at(doorbell) }] }, serve: [BELL] },
			context,
		);
		function Bell() {
			return <p>{useThing(BellKind, webshop, bell, NO_READ).kind}</p>;
		}
		page.render(<Bell />);
		await page.screen.findByText("unavailable");
		page.behavior.setThings(webshop, at(BellKind.name));
		await page.screen.findByText("ready");
		page.behavior.setThings(webshop, at(doorbell));
		await page.screen.findByText("unavailable");
	});
});

/** Pi's places `a`, `b`, … by name, each a row of the Selection `Places`. */
function placesTree(names: readonly string[], ids_: (name: string) => WorkspaceId = ids.workspace): StandInPlace {
	return {
		workspace: pi,
		kind: PI,
		name: "Root",
		children: names.map((name) => ({ workspace: ids_(name), kind: ids.kind("pi.test-places.place"), name })),
	};
}

/** A Selection's first page: its first row's name, its rows' count, whether more follow; a click loads more. */
function FirstPage() {
	const rows = useSelection(Places, { workspace: pi });
	if (rows.kind !== "ready") return null;
	return (
		<button type="button" onClick={() => void rows.more(context)}>
			{rows.rows[0]?.name}: {rows.rows.length} {String(rows.moreAfter)}
		</button>
	);
}

/** A Selection's loaded rows: their count (a click loads more) and their names in order. */
function LoadedRows() {
	const rows = useSelection(Places, { workspace: pi });
	if (rows.kind !== "ready") return null;
	return (
		<>
			<button type="button" onClick={() => void rows.more(context)}>
				{rows.rows.length}
			</button>
			<p>{rows.rows.map((row) => row.name).join(",")}</p>
		</>
	);
}

/** Loads `names`' rows page by page through `LoadedRows`, each page showing them in order. */
async function loadsInOrder(page: PageStandIns, names: readonly string[]): Promise<void> {
	for (let count = Math.min(50, names.length); ; count = Math.min(count + 50, names.length)) {
		const more = await page.screen.findByText(String(count));
		assert.equal(document.querySelector("p")?.textContent, names.slice(0, count).join(","));
		if (count === names.length) return;
		await page.user.click(more);
	}
}

/** `count` places named from "Place 100" up, their ids falling as the names rise: an order tied on keys shows. */
function fallingPlaces(count: number) {
	const names = Array.from({ length: count }, (_, at) => `Place ${100 + at}`);
	const idOf = (name: string) => ids.workspace(`s${1000 - Number(name.slice(6))}`);
	return { names, tree: placesTree(names, idOf), rows: names.map(idOf) };
}

describe("page stand-ins: a Selection's rows", () => {
	let page: PageStandIns | undefined;
	afterEach(() => page?.close(context));

	it("seeded at Pi's `PI_WORKSPACE`, reads at it", async () => {
		const [a, b] = [ids.workspace("a"), ids.workspace("b")];
		page = await pageStandIns(
			{ tree: placesTree(["a", "b"]), selections: [{ selection: Places, workspace: PI_WORKSPACE, rows: [a, b] }] },
			context,
		);
		function Rows() {
			const rows = useSelection(Places, { workspace: PI_WORKSPACE });
			return rows.kind === "ready" ? <p>ready {rows.rows.length}</p> : null;
		}
		page.render(<Rows />);
		await page.screen.findByText("ready 2");
	});

	it("a row aging out leaves the others as they were: no row renders again", async () => {
		const [a, b] = [ids.workspace("a"), ids.workspace("b")];
		page = await pageStandIns(
			{ tree: placesTree(["a", "b"]), selections: [{ selection: Places, workspace: pi, rows: [a, b] }] },
			context,
		);
		const Item = memo(function Item({ row }: { readonly row: SelectionRow }) {
			return <span>{row.name}</span>;
		});
		function Rows() {
			const rows = useSelection(Places, { workspace: pi });
			if (rows.kind !== "ready") return null;
			return (
				<>
					<p>{rows.rows.length}</p>
					{rows.rows.map((row) => (
						<Item key={row.row} row={row} />
					))}
				</>
			);
		}
		page.render(<Rows />);
		await page.screen.findByText("2");
		assert.deepEqual(page.rendered("Item"), [a, b]);
		page.behavior.setRows(Places, pi, [b]);
		await page.screen.findByText("1");
		assert.deepEqual(page.rendered("Item"), []);
		// A row put in front of it: only the new row renders, the kept one keeps its place in the order.
		page.behavior.setRows(Places, pi, [a, b]);
		await page.screen.findByText("2");
		assert.deepEqual(page.rendered("Item"), [a]);
		assert.deepEqual(
			[...document.querySelectorAll("span")].map((span) => span.textContent),
			["a", "b"],
		);
	});

	it("the first of 51 rows aging out keeps the window's end: 49 rows, more after, nothing fetched", async () => {
		// Ids falling as the names rise: an order field that followed the array's index would tie past the window's end.
		const { tree, rows } = fallingPlaces(51);
		page = await pageStandIns({ tree, selections: [{ selection: Places, workspace: pi, rows }] }, context);
		page.render(<FirstPage />);
		await page.screen.findByText("Place 100: 50 true");
		page.behavior.setRows(Places, pi, rows.slice(1));
		await page.screen.findByText("Place 101: 49 true");
		assert.deepEqual(page.log.calls, [], "no page fetched");
	});

	it("rows put one after another at one place keep the order set: 53 new rows below the first", async () => {
		const { names, tree, rows } = fallingPlaces(55);
		page = await pageStandIns(
			{ tree, selections: [{ selection: Places, workspace: pi, rows: [rows[0]!, rows[54]!] }] },
			context,
		);
		// Each new row goes right below the first, into the same ever narrower gap.
		for (let at = 53; at > 0; at--) page.behavior.setRows(Places, pi, [rows[0]!, ...rows.slice(at)]);
		page.render(<LoadedRows />);
		await loadsInOrder(page, names);
	});

	it("rows put in the middle, at the end and in front, then 60 times in front, page in the order set", async () => {
		const { names, tree, rows } = fallingPlaces(154);
		page = await pageStandIns(
			{ tree, selections: [{ selection: Places, workspace: pi, rows: [rows[80]!, rows[140]!] }] },
			context,
		);
		page.behavior.setRows(Places, pi, rows.slice(80, 141));
		page.behavior.setRows(Places, pi, rows.slice(80));
		page.behavior.setRows(Places, pi, rows.slice(60));
		for (let at = 59; at >= 0; at--) page.behavior.setRows(Places, pi, rows.slice(at));
		page.render(<LoadedRows />);
		await loadsInOrder(page, names);
	});

	it("a thing's marks given with it reach its Selection row", async () => {
		const bells = plugin("test.bells").selection("bells", {
			kinds: [BellKind],
			depth: "here",
			sort: [{ by: "name", dir: "asc" }],
		});
		page = await pageStandIns(
			{
				as: { person: ids.person("anna"), name: "Anna", owner: true },
				tree: { ...TREE, things: [] },
				selections: [{ selection: bells, workspace: pi, rows: [] }],
			},
			context,
		);
		function Rows() {
			const rows = useSelection(bells, { workspace: pi });
			return rows.kind === "ready" ? (
				<p>
					{rows.rows[0]?.name ?? "none"} {String(rows.rows[0]?.marks.seen)}
				</p>
			) : null;
		}
		page.render(<Rows />);
		await page.screen.findByText("none undefined");
		const pole = ids.thing("pole");
		page.behavior.setThings(pi, [
			{ thing: pole, kind: BellKind.name, name: "Pole", ticks: ["hear"], marks: { seen: true } },
		]);
		page.behavior.setRows(bells, pi, [pole]);
		await page.screen.findByText("Pole true");
		// Given again without marks, the thing keeps the ones it has.
		page.behavior.setThings(pi, [{ thing: pole, kind: BellKind.name, name: "Pole bell", ticks: ["hear"] }]);
		await page.screen.findByText("Pole bell true");
	});
});

describe("page stand-ins: the calls' log", () => {
	let page: PageStandIns | undefined;
	afterEach(() => page?.close(context));

	it("records a kind's method as it is called, its stand-in's own answer or a refusal, once each", async () => {
		page = await pageStandIns({ tree: TREE, serve: [BELL] }, context);
		const rings: string[] = [];
		function Bell() {
			const held = useThing(BellKind, webshop, bell, NO_READ);
			if (held.kind !== "ready") return null;
			const pull = held.held.can.pull;
			return pull === undefined ? null : (
				<button
					type="button"
					onClick={() =>
						void pull.ring({}, context).then(
							(count) => rings.push(String(count)),
							() => rings.push("refused"),
						)
					}
				>
					Ring
				</button>
			);
		}
		page.render(<Bell />);
		await page.user.click(await page.screen.findByText("Ring"));
		await waitFor(() => assert.deepEqual(rings, ["4"]));
		assert.deepEqual(
			page.log.calls.map(({ contract, method, params, args }) => [contract, method, params, args]),
			[[BellKind.name, "ring", { workspace: webshop, thing: bell }, {}]],
		);
	});

	it("records a refused call of a kind's stand-in once", async () => {
		page = await pageStandIns(
			{
				tree: TREE,
				serve: [
					standIn(BellKind, ({ self, answer }) => ({
						rings: () => self.derive([], () => 1),
						rang: () => self.events(),
						ring: (args, ctx) => answer("ring", args, ctx),
					})),
				],
			},
			context,
		);
		const outcome: string[] = [];
		function Bell() {
			const held = useThing(BellKind, webshop, bell, NO_READ);
			const pull = held.kind === "ready" ? held.held.can.pull : undefined;
			return pull === undefined ? null : (
				<button type="button" onClick={() => void pull.ring({}, context).catch(() => outcome.push("refused"))}>
					Ring
				</button>
			);
		}
		page.render(<Bell />);
		await page.user.click(await page.screen.findByText("Ring"));
		await waitFor(() => assert.deepEqual(outcome, ["refused"]));
		assert.deepEqual(
			page.log.calls.map(({ method }) => method),
			["ring"],
		);
	});

	it("records a Selection's `more` with its list's params", async () => {
		const names = Array.from({ length: 51 }, (_, at) => `Place ${100 + at}`);
		const rows = names.map((name) => ids.workspace(name));
		page = await pageStandIns(
			{ tree: placesTree(names), selections: [{ selection: Places, workspace: pi, rows }] },
			context,
		);
		page.render(<FirstPage />);
		await page.user.click(await page.screen.findByText("Place 100: 50 true"));
		await page.screen.findByText("Place 100: 51 false");
		assert.deepEqual(
			page.log.calls.map(({ contract, method, params }) => [contract, method, params.selection, params.workspace]),
			[[SelectionList.name, "more", Places.name, pi]],
		);
	});
});

describe("page stand-ins: any other contract", () => {
	let page: PageStandIns | undefined;
	afterEach(() => page?.close(context));

	it("serves a contract with a `StandIn` of the test's own: its list over rows the test sets, live", async () => {
		const notices = standInRows("notices", NoticeOrder, [{ id: "a", text: "first" }]);
		page = await pageStandIns(
			{
				tree: TREE,
				serve: [
					notices,
					{
						serve: (host) =>
							host.serve(
								Notices,
								(_params, _principal, _admitted, self) => ({ list: notices.list(self, "list").value }),
								{ admit: () => constant(allow({})) },
							),
					},
				],
			},
			context,
		);
		function Shown() {
			const held = useHeld(Notices, {}, NOTICES);
			return held.kind === "ready" ? <p>{held.held.data.list.rows.map((row) => row.text).join()}</p> : null;
		}
		page.render(<Shown />);
		await page.screen.findByText("first");
		notices.set([
			{ id: "b", text: "second" },
			{ id: "a", text: "first" },
		]);
		// In the list's order: by key.
		await page.screen.findByText("first,second");
		assert.deepEqual(page.errors, []);
	});

	/** What the feed's reader reads: its view. */
	const VIEW = ["view"] as const;

	it("serves a session's worker contract with `StandIn.session`, on that session's host, live", async () => {
		const session = ids.session("release-notes");
		const conversations = await conversationStandIn(session, context, ["read", "send"]);
		try {
			page = await pageStandIns({ tree: TREE, serve: [conversations.standIn] }, context);
			function Feed() {
				const feed = useHeld(AgentConversation, { session, conversation: ROOT_CONVERSATION }, VIEW);
				// Durable's view (`unknown` on the contract).
				const view = feed.kind === "ready" ? (feed.held.data.view as ConversationView | null) : undefined;
				return feed.kind === "ready" ? (
					<p>{`${view?.entries.length} ${feed.held.can.send === undefined ? "reads" : "sends"}`}</p>
				) : (
					<p>{feed.kind}</p>
				);
			}
			page.render(<Feed />);
			await page.screen.findByText("0 sends");
			await conversations.writes.answer({ text: "done" }, context);
			await page.screen.findByText("1 sends");
			assert.deepEqual(page.errors, []);
		} finally {
			// Closed here, also when an assertion failed: the page before the conversations, a throwing close still
			// releasing the harness.
			try {
				await page?.close(context);
			} finally {
				page = undefined;
				await conversations.close(context);
			}
		}
	});

	it("refuses a hold at a session no stand-in names, `forbidden`, whether or not another is named", async () => {
		const named = ids.session("release-notes");
		const unnamed = ids.session("other");
		const conversations = await conversationStandIn(named, context);
		try {
			for (const serve of [[], [conversations.standIn]]) {
				page = await pageStandIns({ tree: TREE, serve }, context);
				await assert.rejects(
					page.host.root(async (ctx) => {
						const held = withTicks(
							await ctx.get(AgentConversation, { session: unnamed, conversation: ROOT_CONVERSATION }),
							"read",
						)!;
						await until(held.view, () => true, ctx);
					}, context),
					{ code: "forbidden" },
					`refused with ${serve.length} named`,
				);
				await page.close(context);
				page = undefined;
			}
		} finally {
			try {
				await page?.close(context);
			} finally {
				page = undefined;
				await conversations.close(context);
			}
		}
	});
});

describe("page stand-ins: renders", () => {
	let page: PageStandIns | undefined;
	afterEach(() => page?.close(context));

	it("counts a `memo` with a comparison of its own under its key", async () => {
		page = await pageStandIns({}, context);
		const Row = memo(
			function Row() {
				return <p>row</p>;
			},
			() => true,
		);
		page.render(<Row key="r" />);
		await page.screen.findByText("row");
		assert.deepEqual(page.rendered("Row"), ["r"]);
	});

	it("renders under StrictMode: a write in render runs twice, a mount's effect runs, cleans up, runs again; one render counted", async () => {
		page = await pageStandIns({}, context);
		const steps: string[] = [];
		function Leaky() {
			steps.push("render");
			useEffect(() => {
				steps.push("effect");
				return () => void steps.push("cleanup");
			}, []);
			return <p>leaky</p>;
		}
		page.render(<Leaky />);
		await page.screen.findByText("leaky");
		await waitFor(() =>
			assert.equal(steps.join(" "), "render render effect cleanup effect", "StrictMode's double render and replay"),
		);
		assert.deepEqual(page.rendered("Leaky"), [null], "one commit, one render counted");
	});

	it("counts a `memo` around a `memo` with a comparison under the outer one's key", async () => {
		page = await pageStandIns({}, context);
		const Row = memo(
			memo(
				function Row() {
					return <p>row</p>;
				},
				() => true,
			),
		);
		page.render(<Row key="r" />);
		await page.screen.findByText("row");
		assert.deepEqual(page.rendered("Row"), ["r"]);
	});
});

/** A component whose sheet opens at its mount (as a dialog's does), `ended` told `name` once it ends. */
function MountedSheet({ name, ended }: { readonly name: string; readonly ended: string[] }) {
	const sheet = useSheet();
	const { open } = sheet;
	useEffect(() => open("sheet", { ended: () => ended.push(name) }), [open, name, ended]);
	return sheet.isOpen("sheet") ? <p>{`${name} open`}</p> : null;
}

/** The kinds of the page's moves since `from`. */
function kinds(page: PageStandIns, from: number): string[] {
	return page.log.moves.slice(from).map(({ kind }) => kind);
}

/** A button opening the sheet "help", "open" while it is. */
function HelpSheet() {
	const sheet = useSheet();
	return (
		<button type="button" onClick={() => sheet.open("help")}>
			{sheet.isOpen("help") ? "open" : "show"}
		</button>
	);
}

/** Draws `HelpSheet` on `page` and opens the sheet. */
async function helpOpen(page: PageStandIns): Promise<void> {
	page.render(<HelpSheet />);
	await page.user.click(await page.screen.findByText("show"));
	await page.screen.findByText("open");
}

describe("page stand-ins: closing", () => {
	it("releases every reference the page held at once: none lingers", async () => {
		const page = await pageStandIns({ tree: TREE }, context);
		function Probe() {
			return <span>{useWorkspace(pi, NO_READ).kind}</span>;
		}
		page.render(<Probe />);
		await page.screen.findByText("ready");
		await page.close(context);
		assert.equal(heldStoreOf(page.host).lingering, 0);
	});

	it("leaves the closed page, its hosts, window and document collectable once another page started", async () => {
		function Probe() {
			const held = useWorkspace(pi, CHILDREN);
			const narrow = useNarrowViewport();
			return (
				<p>
					{held.kind} {String(narrow)} {held.kind === "ready" ? held.held.data.children.rows.length : ""}
				</p>
			);
		}
		async function run(): Promise<WeakRef<object>[]> {
			const page = await pageStandIns({ tree: TREE }, context);
			page.render(<Probe />);
			await page.screen.findByText(/ready/);
			const refs = [page, page.host, page.server, window, document].map((value) => new WeakRef(value));
			await page.close(context);
			return refs;
		}
		const refs = await run();
		const next = await run();
		const kept = ["page", "host", "server", "window", "document"].filter((_, at) => refs[at]!.deref() !== undefined);
		assert.ok(await collected(refs), `kept: ${kept.join(", ")}`);
		assert.equal(next.length, 5);
	});

	it("lets no traversal of a sheet released at the close land after it", async () => {
		const page = await pageStandIns({}, context);
		await helpOpen(page);
		await page.close(context);
		const moves = page.log.moves.length;
		await turn();
		assert.equal(page.log.moves.length, moves);
	});

	it("ends the history first: a sheet's traversal never lands while a facet's close takes a while", async () => {
		const slow = defineFacet((host) =>
			contribute(host, "test.slow-close", (self) => {
				self.open(
					async () => 1,
					() => turn(),
				);
			}),
		);
		const page = await pageStandIns({ facets: [{ name: "slow", facet: slow }] }, context);
		await helpOpen(page);
		const moves = page.log.moves.length;
		await page.close(context);
		assert.deepEqual(page.log.moves.slice(moves), []);
	});

	it("answers media queries as a browser does: ranges, the screen's sides, and, or and groups of them", async () => {
		const page = await pageStandIns({ viewport: { width: 874, height: 402, phone: true } }, context);
		const matching = (query: string) => window.matchMedia(query).matches;
		assert.deepEqual(
			[
				"(width < 48rem)",
				"(width >= 48rem) and (pointer: coarse)",
				"(width < 48rem) or (height < 30rem)",
				"(width < 48rem) or ((pointer: coarse) and ((device-width < 600px) or (device-height < 600px)))",
				"((width < 48rem) or (pointer: fine)) and (hover: none)",
			].map(matching),
			[false, true, true, true, false],
		);
		await page.close(context);
	});

	it("lets go of the media queries' listeners: none fires in the next page", async () => {
		const page = await pageStandIns({ viewport: PHONE }, context);
		let fired = 0;
		window.matchMedia("(width < 48rem)").addEventListener("change", () => fired++);
		await page.close(context);
		const next = await pageStandIns({ viewport: DESKTOP }, context);
		await next.close(context);
		assert.equal(fired, 0);
	});

	it("closes the server and the window when a page facet's close throws, and throws what failed", async (t) => {
		let serverClosed = false;
		const failing = defineFacet((host) =>
			contribute(host, "test.fail-close", (self) => {
				self.open(
					async () => 1,
					() => {
						throw new Error("the facet's close failed");
					},
				);
			}),
		);
		const page = await pageStandIns(
			{
				facets: [{ name: "failing", facet: failing }],
				serve: [
					{
						serve: (host) =>
							contribute(host, "test.check-close", (self) => {
								self.open(
									async () => 1,
									() => {
										serverClosed = true;
									},
								);
							}),
					},
				],
			},
			context,
		);
		const closing = t.mock.method(window, "close");
		await assert.rejects(page.close(context), AggregateError);
		assert.equal(serverClosed, true);
		assert.equal(closing.mock.callCount(), 1, "the window closed");
	});

	it("a start that fails closes what it opened and keeps its own error: `console.error` back as it was", async () => {
		const before = console.error;
		await assert.rejects(pageStandIns({ storage: { grid: "x".repeat(5_000_001) } }, context), {
			name: "QuotaExceededError",
		});
		assert.equal(console.error, before);
	});
});

describe("`/v1/testing/page`", () => {
	it("exports the page stand-ins and the test's own stand-ins", () => {
		assert.deepEqual(Object.keys(testingPage).sort(), [
			"insertText",
			"pageStandIns",
			"standIn",
			"standInRows",
			"standInValue",
		]);
	});
});

/** A hold reading no member. */
const NO_READ = [] as const;

/** A hold reading the thing's name. */
const NAME = ["name"] as const;

/** What the install's default is read for. */
const APP = ["app"] as const;

/** What a place's line reads. */
const INFO_MAKES = ["info", "makes"] as const;
