// `ThingPart` on page stand-ins (`src/things/thing-part.ts`): an embedded view keeps its piece in the part's own state,
// and that state belongs to the thing it shows: another thing, already held and located, starts at the view's start,
// never at the piece the first thing's view moved to.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, defineFacet } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { pageStandIns, standIn } from "@earendil-works/pi-roam/v1/testing/page";
import {
	type RouteShape,
	ThingPart,
	type ThingViewProps,
	thingPage,
	useLocate,
	useThing,
} from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { BellKind, messages } from "../../../test/plugins/hooks-probe/contract.ts";

const pi = ids.workspace("pi");
const first = ids.thing("first-bell", BellKind);
const second = ids.thing("second-bell", BellKind);

/** The view's piece: `start`, or another word. */
const PIECE: RouteShape<string> = {
	parse: (segments) => ({ value: segments[0] ?? "start", inner: segments.slice(1) }),
	format: (value) => (value === "start" ? [] : [value]),
};

/** The bell's view: its piece, and a move to `detail`. */
function BellView({ thing, route }: ThingViewProps<typeof BellKind, readonly [], string>) {
	return (
		<div data-thing={thing} data-testid="piece">
			{route.value}
			<button type="button" onClick={() => route.go("detail")}>
				Detail
			</button>
		</div>
	);
}

/** The bell kind's page, its one view on `PIECE`. */
const facet = defineFacet((_host, self) => {
	thingPage(self, BellKind, {
		title: messages.message("kindTitle"),
		icon: () => null,
		views: [
			{
				id: ids.view("roam-test-hooks-probe.bell"),
				title: messages.message("view"),
				area: "main",
				component: BellView,
				route: PIECE,
			},
		],
	});
});

/** `ThingPart` showing `thing`'s view, the second bell held and located beside it all along (a warm switch). */
function Embedding({ thing }: { readonly thing: typeof first }) {
	const located = useLocate({ kind: "thing", workspace: pi, thing: second });
	const held = useThing(BellKind, pi, second, NO_READ);
	return (
		<>
			<p data-testid="warm">
				{located.kind}:{held.kind}
			</p>
			<ThingPart part="roam-test-hooks-probe.bell" thing={thing} workspace={pi} />
		</>
	);
}

/** A hold reading no member. */
const NO_READ = [] as const;

describe("ThingPart's embedded view", () => {
	// Astra, ERNDL-1744 review round 1: the piece lived above the view's key, so the next thing got the first's.
	it("starts another thing at the view's start, not at the piece the first one moved to", async () => {
		const page = await pageStandIns(
			{
				tree: {
					workspace: pi,
					kind: ids.kind("pi.things.pi"),
					name: "Root",
					things: [first, second].map((thing) => ({ thing, kind: BellKind.name, name: thing, ticks: ["hear"] })),
				},
				serve: [
					standIn(BellKind, ({ self }) => ({
						rings: () => self.derive([], () => 0),
						rang: () => self.events(),
						ring: async () => 0,
					})),
				],
				builtIns: ["things"],
				facets: [{ name: "roam-test-hooks-probe", facet }],
			},
			context,
		);
		try {
			page.render(<Embedding thing={first} />);
			await waitFor(() => assert.equal(page.screen.getByTestId("warm").textContent, "ready:ready"));
			await page.user.click(await page.screen.findByRole("button", { name: "Detail" }));
			await waitFor(() => assert.equal(page.screen.getByTestId("piece").textContent, "detailDetail"));
			page.render(<Embedding thing={second} />);
			await waitFor(() => assert.equal(page.screen.getByTestId("piece").getAttribute("data-thing"), second));
			assert.equal(page.screen.getByTestId("piece").textContent, "startDetail", "the second bell's own piece");
			assert.deepEqual(page.errors, []);
		} finally {
			await page.close(context);
		}
	});
});
