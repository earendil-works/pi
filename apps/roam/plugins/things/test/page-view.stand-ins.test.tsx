// The page host's rendering (`page-view.tsx`) on page stand-ins: a piece correction (the app's route reading none of
// its piece, so its start replaces it) changes the address only from the page decided for it (`current`); a page only
// still drawn while the next address loads (`current={false}`) leaves the address as it is, whatever asks, and asks
// again once it turns current, still mounted (`PageCurrent`), once only when its piece turns unreadable in the very
// render it turns current. The app renders again only for its props (the frame's own renders draw it not), and its
// subtree knows it by its id (`useDrawingApp`), across a move inside it too. In a browser, the kept page while a
// real move waits: `test/drawn-page.test.ts`.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, defineFacet, plugin, Translations } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import {
	type AppProps,
	appView,
	FolderIcon,
	navigate,
	PageView,
	useLinks,
	usePageView,
} from "@earendil-works/pi-roam/v1/web";
import { useDrawingApp, useRoute } from "@earendil-works/pi-roam/v1/web/kit";
import { fireEvent, waitFor } from "@testing-library/dom";
import { type ComponentProps, useEffect, useState } from "react";

const pi = ids.workspace("pi");

/** The address the page starts at; moves to it (the page keying its entry) change nothing. */
const START = `/w/${pi}/-/bad?app=roam-piece-probe.app`;

/** An app whose piece is one segment, `ok`, or none: anything else is no piece of its. */
const probe = plugin("roam-piece-probe");
const messages = probe.messages({ en: { app: "Piece" } });
const APP = "roam-piece-probe.app";
const pieceWeb = defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	appView<string | undefined>(self, {
		id: probe.app("app"),
		title: messages.message("app"),
		icon: FolderIcon,
		component: PieceApp,
		route: {
			parse: (piece) =>
				piece.length === 0 || (piece.length === 1 && piece[0] === "ok")
					? { value: piece[0], inner: [] }
					: undefined,
			format: (value) => (value === undefined ? [] : [value]),
		},
	});
});

/** The app drawing the page as the gear app's first render read it (`useDrawingApp`), and its renders' readings. */
const gearSeen = { drawing: [] as (string | undefined)[] };

/** An app declaring its Settings piece (`~settings`), whose gear opens the place's Settings face from its first render. */
const gear = plugin("roam-gear-probe");
const gearMessages = gear.messages({ en: { app: "Gear" } });
const GEAR = "roam-gear-probe.app";
const gearWeb = defineFacet((_host, self) => {
	self.contribute(Translations, gearMessages.translations);
	appView(self, {
		id: gear.app("app"),
		title: gearMessages.message("app"),
		icon: FolderIcon,
		component: GearApp,
		route: {
			parse: (piece) =>
				piece.length === 0
					? { value: "main" as const, inner: [] }
					: piece[0] === "~settings"
						? { value: "settings" as const, inner: piece.slice(1) }
						: undefined,
			format: (value) => (value === "settings" ? ["~settings"] : []),
		},
		settingsPiece: "settings",
	});
});

/** The gear app: its gear (`[data-gear]`) opens Pi's Settings face; what it reads of the drawing app, kept. */
function GearApp({ route }: AppProps<"main" | "settings">) {
	const links = useLinks();
	gearSeen.drawing.push(useDrawingApp());
	return (
		<button
			data-gear={route.value}
			onClick={() => links.open({ kind: "workspace", workspace: pi }, { kind: "settings" })}
			type="button"
		>
			gear
		</button>
	);
}

/** The app each render of the probe app's subtree read as drawing it (`useDrawingApp`), in order. */
const drawing: (string | undefined)[] = [];

/** The probe app: its mark, and a part of it reading the app drawing it. */
function PieceApp(_props: AppProps<string | undefined>) {
	return (
		<p data-piece-app="">
			<DrawingReader />
		</p>
	);
}

/** A part of the probe app: each render, the app it reads as drawing it. */
function DrawingReader() {
	drawing.push(useDrawingApp());
	return null;
}

/** The page as a frame draws it, current, renders again (with nothing of the page changed) at each press of its bump. */
function Bumping() {
	const [bumps, setBumps] = useState(0);
	return (
		<>
			<button data-bump="" onClick={() => setBumps(bumps + 1)} type="button">
				{bumps}
			</button>
			<PageView current={true} page={usePageView()} />
		</>
	);
}

/** The page as a frame draws it, `current` as given; after it, a mark its effect sets once the page's effects ran. */
function Frame({ current }: { readonly current: boolean }) {
	return (
		<>
			<PageView current={current} page={usePageView()} />
			<Settled current={current} />
		</>
	);
}

/**
 * Marks the document with `current` once its effect ran with the app drawn: a sibling after the page, so the page's own
 * effects of that commit ran before it.
 */
function Settled({ current }: { readonly current: boolean }) {
	useEffect(() => {
		if (document.querySelector("[data-piece-app]") !== null)
			document.documentElement.dataset.settled = String(current);
	});
	return null;
}

/**
 * The page as a frame draws it, only still drawn while its address names the piece `ok`: so a move from there to `bad`
 * turns the piece unreadable and the page current in one render (and current it stays once corrected).
 */
function Flipping() {
	const route = useRoute();
	const current = !(route.kind === "target" && route.piece[0] === "ok");
	return <Frame current={current} />;
}

/** A page stand-in at Pi in the probe app, at `address` (by default a piece the app can't read). */
function opened(address = START): Promise<PageStandIns> {
	return pageStandIns(
		{
			tree: { workspace: pi, kind: ids.kind("pi.things.pi"), name: "Root" },
			builtIns: ["things"],
			facets: [{ name: "roam-piece-probe", facet: pieceWeb }],
			address,
		},
		context,
	);
}

describe("PageView's props", () => {
	it("take whether the page is the decided one, never left out", () => {
		const page: ComponentProps<typeof PageView>["page"] = { kind: "loading" };
		// @ts-expect-error `current` is required: a frame says whether it draws the decided page
		const props: ComponentProps<typeof PageView> = { page };
		assert.equal(props.page.kind, "loading");
	});
});

describe("a piece's correction", () => {
	let page: PageStandIns | undefined;
	afterEach(async () => {
		delete document.documentElement.dataset.settled;
		await page?.close(context);
	});

	it("replaces the address from the page decided for it", async () => {
		page = await opened();
		page.render(<Frame current={true} />);
		await waitFor(() =>
			assert.deepEqual(
				page!.log.moves.filter((move) => move.to !== START),
				[{ kind: "replace", to: `/w/${pi}?app=${APP}` }],
				"the start, in place",
			),
		);
		assert.deepEqual(page.errors, []);
	});

	it("asks the correction again once the page still drawn turns current, the app kept mounted", async () => {
		page = await opened();
		page.render(<Frame current={false} />);
		await waitFor(() => assert.equal(document.documentElement.dataset.settled, "false"));
		const drawn = document.querySelector("[data-piece-app]");
		assert.deepEqual(
			page.log.moves.filter((move) => move.to !== START),
			[],
			"none while only still drawn",
		);
		page.render(<Frame current={true} />);
		await waitFor(() => assert.equal(document.documentElement.dataset.settled, "true"));
		assert.deepEqual(
			page.log.moves.filter((move) => move.to !== START),
			[{ kind: "replace", to: `/w/${pi}?app=${APP}` }],
			"the start, in place, once current",
		);
		assert.ok(drawn !== null && document.querySelector("[data-piece-app]") === drawn, "the same app, mounted");
		assert.deepEqual(page.errors, []);
	});

	it("asks once when its piece turns unreadable in the very render the page turns current", async () => {
		page = await opened(`/w/${pi}/-/ok?app=${APP}`);
		page.render(<Flipping />);
		await waitFor(() => assert.equal(document.documentElement.dataset.settled, "false"));
		const before = page.log.moves.length;
		// The next address names a piece the app can't read, and the page drawing it is current in that same render.
		navigate(START);
		await waitFor(() => assert.equal(location.pathname + location.search, `/w/${pi}?app=${APP}`));
		await waitFor(() => assert.equal(document.documentElement.dataset.settled, "true"));
		const fixes = page.log.moves.slice(before).filter((move) => move.kind === "replace");
		assert.deepEqual(fixes, [{ kind: "replace", to: `/w/${pi}?app=${APP}` }], "one correction in the commit");
		assert.deepEqual(page.errors, []);
	});

	it("leaves the address alone from a page only still drawn", async () => {
		page = await opened();
		page.render(<Frame current={false} />);
		await waitFor(() => assert.equal(document.documentElement.dataset.settled, "false"));
		assert.deepEqual(
			page.log.moves.filter((move) => move.to !== START),
			[],
			"no replace of the next address's entry",
		);
		assert.deepEqual(page.errors, []);
	});
});

describe("the app's renders", () => {
	let page: PageStandIns | undefined;
	afterEach(async () => {
		await page?.close(context);
		drawing.length = 0;
	});

	it("render it again only for its props, not at the frame's own renders", async () => {
		page = await opened(`/w/${pi}?app=${APP}`);
		page.render(<Bumping />);
		await waitFor(() => assert.ok(document.querySelector("[data-piece-app]") !== null));
		page.rendered("PieceApp");
		for (let bump = 1; bump <= 3; bump++) {
			fireEvent.click(document.querySelector("[data-bump]")!);
			await waitFor(() => assert.equal(document.querySelector("[data-bump]")?.textContent, String(bump)));
		}
		assert.deepEqual(page.rendered("PieceApp"), [], "the frame's renders draw the app not");
		assert.deepEqual(page.errors, []);
	});

	it("tell its subtree it is the app drawing it, by its id, across a move inside it", async () => {
		page = await opened(`/w/${pi}?app=${APP}`);
		page.render(<Bumping />);
		await waitFor(() => assert.ok(document.querySelector("[data-piece-app]") !== null));
		navigate(`/w/${pi}/-/ok?app=${APP}`);
		await waitFor(() => assert.equal(location.pathname + location.search, `/w/${pi}/-/ok?app=${APP}`));
		await waitFor(() => assert.ok(drawing.length > 1, "the app rendered for its new piece"));
		assert.deepEqual(new Set(drawing), new Set([APP]), "every render read the app's own id");
		assert.deepEqual(page.errors, []);
	});
});

describe("an open from inside an app", () => {
	let page: PageStandIns | undefined;
	afterEach(async () => {
		await page?.close(context);
		gearSeen.drawing.length = 0;
	});

	it("goes to the app's Settings piece, also on its first render", async () => {
		page = await pageStandIns(
			{
				tree: {
					workspace: pi,
					kind: ids.kind("pi.things.pi"),
					name: "Root",
					opensWith: { kind: "app", app: ids.view(GEAR) },
				},
				builtIns: ["things"],
				facets: [{ name: "roam-gear-probe", facet: gearWeb }],
				// The place's own address, naming no app: the page resolves its Opens with, in place.
				address: `/w/${pi}`,
			},
			context,
		);
		page.render(<Bumping />);
		const button = await page.screen.findByText("gear");
		// Pressed in the commit it first shows in.
		fireEvent.click(button);
		await waitFor(() => assert.ok(document.querySelector('[data-gear="settings"]') !== null));
		assert.equal(location.pathname + location.search, `/w/${pi}/-/~settings?app=${GEAR}`);
		assert.deepEqual(
			gearSeen.drawing.filter((app) => app !== GEAR),
			[],
			"the drawing app from the first render",
		);
		assert.deepEqual(page.errors, []);
	});
});

describe("an arrival address", () => {
	let page: PageStandIns | undefined;
	afterEach(async () => {
		await page?.close(context);
	});

	it("of a thing's Settings face is replaced in place by its full address", async () => {
		const thing = ids.thing("plans");
		page = await pageStandIns(
			{
				tree: {
					workspace: pi,
					kind: ids.kind("pi.things.pi"),
					name: "Root",
					things: [{ thing, kind: ids.kind("pi.markdown-documents.document"), name: "Plans", ticks: ["read"] }],
				},
				builtIns: ["things"],
				address: `/at/w/${pi}/t/${thing}/settings`,
			},
			context,
		);
		page.render(<Bumping />);
		await waitFor(() => assert.equal(location.pathname + location.search, `/w/${pi}/t/${thing}/settings`));
		assert.deepEqual(
			page.log.moves.filter((move) => move.kind === "replace").at(-1),
			{ kind: "replace", to: `/w/${pi}/t/${thing}/settings` },
			"in place",
		);
		assert.deepEqual(page.errors, []);
	});
});
