// The page's modal route host (`modal-route-host.tsx`, target §21 "Modal routes") over the chrome's frame in a
// page (`chrome-world.tsx`), with modal routes of the case's own: the modal route the address names draws at
// its piece, over the page's app, and opening or closing it renders nothing of the page under it; any change of its
// piece (`route.go` too) is made in place, the modal route mounted on, one Back closing it; a link inside it to another
// page is a step, Back opening it again; an id no plugin registers, and a value naming none, show a dismissible "Not
// available"; a modal route that throws, also its piece's parse, shows its failure in a frame its close button closes,
// and the page under it goes on; another piece tries again.
// roam-test: plugins test/plugins/test-app test/plugins/test-home test/plugins/chrome-kinds

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	defineFacet,
	type PiRoamPrincipal,
	type PluginFacet,
	plugin,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { navigate, type RouteShape, useLinks } from "@earendil-works/pi-roam/v1/web";
import { type ModalRouteProps, modalRouteView } from "@earendil-works/pi-roam/v1/web/kit";
import { waitFor } from "@testing-library/dom";
import { useEffect } from "react";
import { gone, present } from "../../../test/world-page.tsx";
import { chromePage, here, type Tree } from "./chrome-world.tsx";

/**
 * The case's modal routes: a probe at its piece, one that throws, and the probe over a piece whose parse throws for
 * one.
 */
const probe = plugin("x-modal-route-probe");
const PROBE = probe.modalRoute("probe");
const THROWS = probe.modalRoute("throws");
const PARSE_THROWS = probe.modalRoute("parse-throws");

/** The probe's piece: a word, or none. */
const WORD: RouteShape<string | undefined> = {
	parse: (segments) => (segments.length <= 1 ? { value: segments[0], inner: [] } : undefined),
	format: (value) => (value === undefined ? [] : [value]),
};

/** `WORD`, its parse throwing for `bad` (a plugin's bug). */
const THROWING_WORD: RouteShape<string | undefined> = {
	parse: (segments) => {
		if (segments[0] === "bad") throw new Error("the piece's parse threw");
		return WORD.parse(segments);
	},
	format: WORD.format,
};

/** How many times a probe mounted. */
let mounts = 0;

/** The place the probe links to: the case's `O`, once its page is open. */
let other: WorkspaceId | undefined;

/** The probe: its piece, a step of its piece, a link to another place, its close. */
function Probe({ route, close }: ModalRouteProps<string | undefined>) {
	const links = useLinks();
	useEffect(() => {
		mounts += 1;
	}, []);
	return (
		<div data-probe={route.value ?? ""}>
			<button data-probe-go="" onClick={() => route.go("next")} type="button">
				next
			</button>
			<a
				data-probe-link=""
				href={other === undefined ? undefined : links.href({ kind: "workspace", workspace: other })}
			>
				other
			</a>
			<button data-probe-close="" onClick={close} type="button">
				close
			</button>
		</div>
	);
}

/** A modal route that throws as it renders. */
function Throws(): never {
	throw new Error("the modal route threw");
}

const modalRoutes: PluginFacet<PiRoamPrincipal> = {
	name: "x-modal-route-probe",
	facet: defineFacet((_host, self) => {
		modalRouteView(self, { id: PROBE, component: Probe, route: WORD });
		modalRouteView(self, { id: THROWS, component: Throws });
		modalRouteView(self, { id: PARSE_THROWS, component: Probe, route: THROWING_WORD });
	}),
};

/**
 * The chrome's page of `C` in the test app, with modal route `modalRoute` open over it where one is given, the case's
 * modal routes registered, all it asked for there; and that page's address.
 */
async function opened(modalRoute?: string, expectErrors?: string) {
	const app = ({ PI, A, C }: Tree) => `/w/${PI}/${A}/${C}?app=roam-test-app.app`;
	const { page, tree } = await chromePage({
		address: (tree) => (modalRoute === undefined ? app(tree) : `${app(tree)}&modal=${modalRoute}`),
		facets: [modalRoutes],
		...(expectErrors === undefined ? {} : { expectErrors }),
	});
	other = tree.O;
	await present("[data-app] [data-items]");
	await page.loaded();
	return { page, app: app(tree) };
}

describe("the modal route host", () => {
	it("draws the modal route at its piece over the page, which renders nothing as it opens and closes", async () => {
		const { page, app } = await opened();
		for (const name of ["KindApp", "AppProbe", "Items"])
			assert.notDeepEqual(page.rendered(name), [], `${name} rendered as the page opened`);
		// Opened by its address, as a link to it does.
		navigate(`${app}&modal=${PROBE}/one`);
		await present("[data-probe='one']");
		assert.ok(document.querySelector("[data-app] [data-items]") !== null, "the page under it");
		await page.user.click(document.querySelector<HTMLElement>("[data-probe-close]")!);
		await gone("[data-probe]");
		// Effects may still commit after what the DOM shows.
		await page.loaded();
		assert.equal(here(), app, "back to the page under it");
		for (const name of ["KindApp", "AppProbe", "Items"])
			assert.deepEqual(page.rendered(name), [], `${name} rendered nothing`);
	});

	// Review round 2 (A.3): one history entry per modal route.
	it("makes any change of its piece in place, a step asked too, the modal route mounted on; one Back closes it", async () => {
		const { page, app } = await opened();
		navigate(`${app}&modal=${PROBE}/one`);
		await present("[data-probe='one']");
		const [before, mounted] = [page.moves.length, mounts];
		await page.user.click(document.querySelector<HTMLElement>("[data-probe-go]")!);
		await present("[data-probe='next']");
		assert.deepEqual(page.moves.slice(before), [{ kind: "replace", to: `${app}&modal=${PROBE}/next` }]);
		assert.equal(mounts, mounted, "not mounted again");
		history.back();
		await gone("[data-probe]");
		assert.equal(here(), app);
	});

	it("follows a link inside it as a step to that page, Back opening it again", async () => {
		const { page } = await opened(`${PROBE}/one`);
		const index = navigation.currentEntry!.index;
		await page.user.click(await present("[data-probe-link]"));
		await gone("[data-probe]");
		await waitFor(() => assert.equal(navigation.currentEntry!.index, index + 1, "a step"));
		assert.ok(!here().includes("modal="), "the page it went to has none");
		history.back();
		await present("[data-probe='one']");
	});

	it("shows a dismissible Not available for an id no plugin registers, and for a value naming none", async () => {
		const { page, app } = await opened("x-modal-route-probe.none");
		for (const modalRoute of ["x-modal-route-probe.none", "Not~One"]) {
			if (here() === app) navigate(`${app}&modal=${modalRoute}`);
			assert.equal(here(), `${app}&modal=${modalRoute}`);
			await present("[data-modal-route-unavailable]");
			await page.user.click(document.querySelector<HTMLElement>("[data-sheet-close]")!);
			await gone("[data-modal-route-unavailable]");
			assert.equal(here(), app, modalRoute);
		}
	});

	it("shows a modal route's failure in a frame its close button closes, the page under it going on", async () => {
		const { page, app } = await opened(THROWS, "the modal route throws");
		await present("[data-sheet-frame] [data-view-error]");
		await present("[data-app] [data-items]");
		await page.user.click(document.querySelector<HTMLElement>("[data-sheet-close]")!);
		await gone("[data-view-error]");
		assert.equal(here(), app);
		// The failure was reported, as any view's: the case's own errors are those, and nothing else.
		assert.ok(page.errors.length > 0 && page.errors.every((error) => String(error).includes("modal route")));
	});

	// Review round 2 (A.6): a piece's parse ran outside the modal route's boundary.
	it("keeps its piece's parse in its boundary: its failure in the frame, the page going on; another piece tries again", async () => {
		const { page, app } = await opened(`${PARSE_THROWS}/bad`, "the bad piece's parse throws");
		await present("[data-sheet-frame] [data-view-error]");
		await present("[data-app] [data-items]");
		navigate(`${app}&modal=${PARSE_THROWS}/good`);
		await present("[data-probe='good']");
		assert.ok(document.querySelector("[data-view-error]") === null, "drawn again");
		// The failure and its report, as any view's: nothing else.
		assert.ok(
			page.errors.length > 0 && page.errors.every((error) => String(error).includes("the piece's parse threw")),
		);
	});
});
