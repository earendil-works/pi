// Page stand-ins (`/v1/testing/page`, `src/api/v1/testing/page/`): a page's components on a real page host in jsdom
// against a stand-in server the test seeds and changes live. A place's level: its children with their facts and marks,
// live (a fact set, a mark set, a child added, renamed, removed), a place on the person's way inert; the person's ticks
// at a place re-admitting the page's hold live (fewer ticks, then none: denied); a things list along the path, nearest
// last, by kind and `from`; a Selection's rows paged as the real list pages them (50 first, `more`), a row aging out;
// `Locate`'s path rows and a thing's placement; a mark set through `MyMarks` reaching the row and the log; a preference
// set from the page, stored and shown; a call the test answers and one it doesn't, both logged; `navigate` and
// `redirect` logged as a push and a replace, the person's Back landing on the entry before; a sheet's open pushing its
// entry, Back closing it; the viewport's form following `setViewport`; a stand-in of another plugin's component token;
// a kind's stand-in admitted with the thing's ticks and denied once they go; the language followed; a real built-in page
// facet (the layout's `PaneLayout`); a React error in `errors`; the entry's names (`test/entry-points.test.ts` pins the
// other entries': this one installs a page's window in the process that imports it). Run with `node --import
// @earendil-works/p4/v1/testing/page` (testing.md, "The page, stand-ins").

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	defineFacet,
	MyMarks,
	Translations,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/p4/v1";
import { DESKTOP, ids, PHONE } from "@earendil-works/p4/v1/testing";
import * as testingPage from "@earendil-works/p4/v1/testing/page";
import { type PageStandIns, pageStandIns, type StandInPlace, standIn } from "@earendil-works/p4/v1/testing/page";
import {
	componentOf,
	navigate,
	redirect,
	useAction,
	useComponent,
	useHeld,
	useLocate,
	useMessages,
	useNarrowViewport,
	useSelection,
	useSheet,
	useThing,
	useThings,
	useWatch,
	useWorkspace,
	plugin as webPlugin,
} from "@earendil-works/p4/v1/web";
import { PaneLayout } from "@earendil-works/p4/v1/web/layout";
import { usePreference } from "@earendil-works/p4/v1/web/preferences";
import { waitFor } from "@testing-library/dom";
import { BellKind, Flag, messages, PARTIAL, Places } from "./plugins/hooks-probe/contract.ts";

const pi = ids.workspace("pi");
const webshop = ids.workspace("webshop");
const s1 = ids.workspace("s1");
const s2 = ids.workspace("s2");
const bell = ids.thing("bell", BellKind);
const PI = ids.kind("pi.things.pi");
const SESSION = ids.kind("pi.sessions.session");
const PROJECT = ids.kind("pi.coding.project");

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
	const held = useWorkspace(workspace, { follow: ["children"] });
	const children = useWatch(held.kind === "ready" ? held.ref.children : undefined);
	if (held.kind !== "ready") return <p>{held.kind}</p>;
	return (
		<div data-ticks={[...held.ref.granted].sort().join(" ")}>
			{children?.rows.map((row) => (
				<p key={row.workspace}>
					{row.name}: {row.presence.kind === "present" ? row.presence.attention : "inert"}
					{row.presence.kind === "present" && row.presence.marks.seen === true ? " (seen)" : ""}
				</p>
			))}
		</div>
	);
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
				"makes present rename renameThing setName setOpensWith setView",
			),
		);
		page.behavior.setTicks(webshop, "none");
		await page.screen.findByText("denied");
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
});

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
			const place = useLocate({ workspace: s1 });
			const thing = useLocate({ workspace: s1, thing: bell });
			const gone = useLocate({ workspace: s1, thing: ids.thing("gone") });
			if (place.kind !== "ready" || thing.kind !== "ready") return null;
			return (
				<p>
					{place.path.map((row) => row.name).join(" > ")}; {thing.placement} {gone.kind}
				</p>
			);
		}
		page.render(<Located />);
		await page.screen.findByText("Root > webshop > Deploy fix; above denied");
		assert.deepEqual(page.errors, []);
	});
});

describe("page stand-ins: calls", () => {
	let page: PageStandIns | undefined;
	afterEach(() => page?.close(context));

	it("stores a mark and a preference the page sets and logs each call; one the test does not answer is refused", async () => {
		page = await pageStandIns(
			{
				tree: TREE,
				answers: ({ method }) => (method === "setName" ? null : undefined),
			},
			context,
		);
		function Acts() {
			const marks = useHeld(MyMarks, {});
			const [flag, setFlag] = usePreference(Flag);
			const held = useWorkspace(webshop);
			const action = useAction();
			if (marks === undefined || held.kind !== "ready") return null;
			const { ref } = held;
			return (
				<>
					<p>flag {String(flag)}</p>
					<button
						type="button"
						onClick={() =>
							action.run((ctx) => marks.set({ workspace: webshop, row: s1, mark: "seen", value: true }, ctx))
						}
					>
						Mark
					</button>
					<button type="button" onClick={() => action.run((ctx) => setFlag(true, ctx))}>
						Flag
					</button>
					<button
						type="button"
						onClick={() => action.run((ctx) => withTicks(ref, "rename")!.setName({ name: "shop" }, ctx))}
					>
						Rename
					</button>
					<button
						type="button"
						onClick={() => action.run((ctx) => withTicks(ref, "move")!.removeThing({ thing: bell }, ctx))}
					>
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
			const held = useThing(BellKind, webshop, bell);
			const rings = useWatch(held.kind === "ready" ? withTicks(held.ref, "hear")?.rings : undefined);
			if (held.kind !== "ready") return <p>{held.kind}</p>;
			return (
				<p>
					{held.ref.name.value} rings {rings}, {withTicks(held.ref, "pull") === undefined ? "no pull" : "pull"}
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
		await page.screen.findByText("denied");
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
		page = await pageStandIns({ tree: TREE }, context);
		function Broken(): never {
			throw new Error("broken on purpose");
		}
		page.render(<Broken />);
		await waitFor(() => assert.ok(page!.errors.some((error) => String(error).includes("broken on purpose"))));
	});
});

describe("`/v1/testing/page`", () => {
	it("exports the page stand-ins and the test's own stand-ins", () => {
		assert.deepEqual(Object.keys(testingPage).sort(), [
			"StandInList",
			"pageStandIns",
			"standIn",
			"standInRows",
			"standInValue",
		]);
	});
});
