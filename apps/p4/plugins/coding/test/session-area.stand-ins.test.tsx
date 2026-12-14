// A session area's view of a thing (`session-area.tsx`, `ViewContent`) on page stand-ins: where the thing's view order
// fails (its `Locate` hold refused), the area shows the failure's words, not "Not available". The area in a browser on
// the real server: `session-area.test.ts`. Run with `node --import @earendil-works/p4/v1/testing/page`.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { allow, constant, BACKGROUND_CONTEXT as context, Locate, ThingPlace } from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/p4/v1/testing/page";
import type { PaneId } from "@earendil-works/p4/v1/web/layout";
import { waitFor } from "@testing-library/dom";
import type { AreaActions } from "../area-moves.ts";
import { ViewContent } from "../session-area.tsx";

const pi = ids.workspace("pi");
const team = ids.workspace("team");
const thing = ids.thing("q");

/** An area's moves that do nothing: the case moves nowhere. */
const ACT: AreaActions = {
	focus: () => {},
	close: () => {},
	arrange: () => {},
	piece: () => {},
	seen: () => {},
	toggle: () => {},
	conversation: () => {},
};

/** Makes every hold of `contract` on `page`'s host throw ("test hold down"): the hold's failed answer. */
function failHolds(page: PageStandIns, contract: string): void {
	const hold = page.host.hold.bind(page.host);
	Object.assign(page.host, {
		hold: (...args: Parameters<typeof hold>) => {
			if (args[0].name === contract) throw new Error("test hold down");
			return hold(...args);
		},
	});
}

describe("a session area's thing", () => {
	let page: PageStandIns | undefined;
	afterEach(() => page?.close(context));

	// Astra, milestone 2: a failed pick drew "Not available".
	it("shows the failure's words where its view order fails", async () => {
		page = await pageStandIns(
			{
				tree: {
					workspace: pi,
					kind: ids.kind("pi.things.pi"),
					name: "Root",
					children: [
						{
							workspace: team,
							kind: ids.kind("pi.coding.project"),
							name: "Team",
							things: [{ thing, kind: ids.kind("p4-test.area-thing"), name: "Q", ticks: ["read"] }],
						},
					],
				},
				builtIns: ["things"],
				allowWarnings: "a hold the test breaks is reported",
				serve: [
					{
						serve: (host) =>
							host.serve(ThingPlace, () => ({ workspace: constant(team) }), {
								admit: () => constant(allow({})),
							}),
					},
				],
			},
			context,
		);
		failHolds(page, Locate.name);
		page.render(
			<ViewContent
				act={ACT}
				conversation={undefined}
				entry={undefined}
				pane={"thing:q" as PaneId}
				piece={[]}
				session={ids.session("s")}
				thing={thing}
			/>,
		);
		await waitFor(() =>
			assert.match(document.querySelector("[data-error-line]")?.textContent ?? "", /test hold down/),
		);
		assert.ok(document.querySelector("[data-things-not-available]") === null);
	});
});
