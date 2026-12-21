// The page's modal route host (`modal-route-host.tsx`, target §21 "Modal routes") over the chrome's frame on page
// stand-ins (`chrome-stand-ins.tsx`), with modal routes of the case's own: the modal route the address names draws at
// its piece, over the page's app, and opening or closing it renders nothing of the page under it; any change of its
// piece (`route.go` too) is made in place, the modal route mounted on, one Back closing it; a link inside it to another
// page is a step, Back opening it again; an id no plugin registers, and a value naming none, show a dismissible "Not
// available"; a modal route that throws, also its piece's parse, shows its failure in a frame its close button closes,
// and the page under it goes on; another piece tries again.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	defineFacet,
	type PiRoamPrincipal,
	type PluginFacet,
	plugin,
} from "@earendil-works/pi-roam/v1";
import type { PageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { navigate, type RouteShape, useLinks } from "@earendil-works/pi-roam/v1/web";
import { type ModalRouteProps, modalRouteView } from "@earendil-works/pi-roam/v1/web/kit";
import { waitFor } from "@testing-library/dom";
import { useEffect } from "react";
import { A, C, chromeStandIns, O, PI } from "./chrome-stand-ins.tsx";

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
			<a data-probe-link="" href={links.href({ kind: "workspace", workspace: O })}>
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

/** The test app's page of `C`. */
const APP_PAGE = `/w/${PI}/${A}/${C}?app=roam-test-app.app`;

/** Waits until something matches `selector`. */
const drawn = (selector: string) =>
	waitFor(() => assert.ok(document.querySelector(selector) !== null, `${selector} drawn`));

/** Waits until nothing matches `selector`. */
const gone = (selector: string) =>
	waitFor(() => assert.ok(document.querySelector(selector) === null, `${selector} gone`));

let page: PageStandIns | undefined;

afterEach(async () => {
	const done = page;
	page = undefined;
	if (done === undefined) return;
	try {
		assert.deepEqual(done.errors, []);
	} finally {
		await done.close(context);
	}
});

/** The chrome's page at `address`, the case's modal routes registered, its app drawn. */
async function opened(address: string): Promise<PageStandIns> {
	page = await chromeStandIns({ address, facets: [modalRoutes] }, context);
	await drawn("[data-app] [data-items]");
	return page;
}

/** The page of `C` with the probe open at `piece`. */
const probing = (piece: string) => `${APP_PAGE}&modal=${PROBE}/${piece}`;

describe("the modal route host", () => {
	it("draws the modal route at its piece over the page, which renders nothing as it opens and closes", async () => {
		const page = await opened(APP_PAGE);
		for (const name of ["KindApp", "AppProbe", "Items"]) page.rendered(name);
		// Opened by its address, as a link to it does.
		navigate(probing("one"));
		await drawn("[data-probe='one']");
		assert.ok(document.querySelector("[data-app] [data-items]") !== null, "the page under it");
		await page.user.click(document.querySelector<HTMLElement>("[data-probe-close]")!);
		await gone("[data-probe]");
		assert.equal(page.history.url, APP_PAGE, "back to the page under it");
		for (const name of ["KindApp", "AppProbe", "Items"])
			assert.deepEqual(page.rendered(name), [], `${name} rendered nothing`);
	});

	// Review round 2 (A.3): one history entry per modal route.
	it("makes any change of its piece in place, a step asked too, the modal route mounted on; one Back closes it", async () => {
		const page = await opened(APP_PAGE);
		navigate(probing("one"));
		await drawn("[data-probe='one']");
		const [before, mounted] = [page.log.moves.length, mounts];
		await page.user.click(document.querySelector<HTMLElement>("[data-probe-go]")!);
		await drawn("[data-probe='next']");
		assert.deepEqual(page.log.moves.slice(before), [{ kind: "replace", to: probing("next") }]);
		assert.equal(mounts, mounted, "not mounted again");
		page.back();
		await gone("[data-probe]");
		assert.equal(page.history.url, APP_PAGE);
	});

	it("follows a link inside it as a step to that page, Back opening it again", async () => {
		const page = await opened(probing("one"));
		await page.user.click(await waitFor(() => document.querySelector<HTMLElement>("[data-probe-link]")!));
		await gone("[data-probe]");
		await waitFor(() => assert.equal(page.history.index, 1, "a step"));
		assert.ok(!page.history.url.includes("modal="), "the page it went to has none");
		page.back();
		await drawn("[data-probe='one']");
	});

	it("shows a dismissible Not available for an id no plugin registers, and for a value naming none", async () => {
		for (const modalRoute of ["x-modal-route-probe.none", "Not~One"]) {
			const page = await opened(`${APP_PAGE}&modal=${modalRoute}`);
			await drawn("[data-modal-route-unavailable]");
			await page.user.click(document.querySelector<HTMLElement>("[data-sheet-close]")!);
			await gone("[data-modal-route-unavailable]");
			assert.equal(page.history.url, APP_PAGE, modalRoute);
			await page.close(context);
			assert.deepEqual(page.errors, []);
		}
		page = undefined;
	});

	it("shows a modal route's failure in a frame its close button closes, the page under it going on", async () => {
		const page = await chromeStandIns(
			{ address: `${APP_PAGE}&modal=${THROWS}`, facets: [modalRoutes], expectErrors: "the modal route throws" },
			context,
		);
		await drawn("[data-sheet-frame] [data-view-error]");
		await drawn("[data-app] [data-items]");
		await page.user.click(document.querySelector<HTMLElement>("[data-sheet-close]")!);
		await gone("[data-view-error]");
		assert.equal(page.history.url, APP_PAGE);
		// The failure was reported, as any view's: the case's own errors are those, and nothing else.
		assert.ok(page.errors.length > 0 && page.errors.every((error) => String(error).includes("modal route")));
		await page.close(context);
	});

	// Review round 2 (A.6): a piece's parse ran outside the modal route's boundary.
	it("keeps its piece's parse in its boundary: its failure in the frame, the page going on; another piece tries again", async () => {
		const at = (piece: string) => `${APP_PAGE}&modal=${PARSE_THROWS}/${piece}`;
		const page = await chromeStandIns(
			{ address: at("bad"), facets: [modalRoutes], expectErrors: "the bad piece's parse throws" },
			context,
		);
		await drawn("[data-sheet-frame] [data-view-error]");
		await drawn("[data-app] [data-items]");
		navigate(at("good"));
		await drawn("[data-probe='good']");
		assert.ok(document.querySelector("[data-view-error]") === null, "drawn again");
		// The failure and its report, as any view's: nothing else.
		assert.ok(
			page.errors.length > 0 && page.errors.every((error) => String(error).includes("the piece's parse threw")),
		);
		await page.close(context);
	});
});
