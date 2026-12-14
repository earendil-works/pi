// The `@` list's own sources on page stand-ins (`party-web.tsx`, `workspace-web.ts`, `things-web.ts`): a list that
// failed ends the source's part of the list with why (the suggestions' line instead of "Nothing found", and never a
// list waiting for a report that never comes); a place a chip added holds no list of the people's or the places'; a
// search that throws before it answers a promise ends its part with why (`mention-search.ts`).

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { allow, constant, BACKGROUND_CONTEXT as context, type JsonValue, RolePlaces } from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, pageStandIns, type StandIn } from "@earendil-works/p4/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import type { ComponentType } from "react";
import { FAILING_PEOPLE } from "../../../test/mentions-stand-ins.ts";
import type { Found, SourceProps } from "../contract.web.ts";
import { useMentionSearch } from "../mention-search.ts";
import { PartySource } from "../party-web.tsx";
import { WorkspaceSource } from "../workspace-web.ts";

const pi = ids.workspace("pi");
const team = ids.workspace("team");
const anna = ids.person("anna");

/** The places list, failing: its factory throws. */
const FAILING_PLACES: StandIn = {
	serve: (host) =>
		host.serve(
			RolePlaces,
			() => {
				throw new Error("the places list broke");
			},
			{ admit: () => constant(allow({})) },
		),
};

/** A page stand-in as Anna in Team, `served` added. */
function opened(served: readonly StandIn[]): Promise<PageStandIns> {
	return pageStandIns(
		{
			as: { person: anna, name: "Anna" },
			tree: {
				workspace: pi,
				kind: ids.kind("pi.things.pi"),
				name: "Root",
				children: [{ workspace: team, kind: ids.kind("p4-test.place"), name: "Team" }],
			},
			serve: [...served],
			allowWarnings: "a list that fails on purpose reports its activation's failure",
		},
		context,
	);
}

/** Renders `Source` for query `q` in Team (its own place unless `base` is false), keeping what it reported. */
function render<R extends JsonValue>(
	page: PageStandIns,
	Source: ComponentType<SourceProps<R>>,
	base = true,
): Found<R>[] {
	const found: Found<R>[] = [];
	const report = (each: Found<R>) => found.push(each);
	page.render(
		<Source
			query="te"
			where={{ workspace: team }}
			scope={{ workspace: team }}
			base={base}
			purpose="insert"
			report={report}
		/>,
	);
	return found;
}

describe("the @ list's own sources", () => {
	let page: PageStandIns | undefined;

	afterEach(async () => {
		await page?.close(context);
		page = undefined;
	});

	// Page audit round 2 (auth-small-2 P2): a failed people list reported nothing found, done, with no word.
	it("people: a failed list says why", async () => {
		page = await opened([FAILING_PEOPLE]);
		const found = render(page, PartySource);
		await waitFor(() => assert.ok(found.some((each) => each.done && each.error !== undefined)));
	});

	// Page audit round 2 (auth-small-2 P1, P2): failed kinds or places reported nothing, so the list waited for good,
	// or nothing found with no word.
	it("workspaces: a failed list says why", async () => {
		page = await opened([FAILING_PLACES]);
		const found = render(page, WorkspaceSource);
		await waitFor(() => assert.ok(found.some((each) => each.done && each.error !== undefined)));
	});

	// Page audit round 2 (auth-small-2 P3): every place a chip added mounted the people's and the places' readers.
	it("a place a chip added holds no list and finds nothing", async () => {
		page = await opened([]);
		const before = page.frames.holds().length;
		const people = render(page, PartySource, false);
		await waitFor(() => assert.ok(people.some((each) => each.done && each.items.length === 0)));
		const contracts = page.frames
			.holds()
			.slice(before)
			.map(({ contract }) => contract);
		assert.ok(!contracts.includes("pi.things.share-list"), contracts.join());
	});

	// Page audit round 2 (auth-small-2 P4): a search throwing before it answered a promise threw in the timer, and the
	// source never reported done.
	it("a search that throws at once ends with why", async () => {
		page = await opened([]);
		const throwing = (): Promise<never> => {
			throw new Error("no search here");
		};
		function Searching(props: SourceProps<JsonValue>) {
			useMentionSearch(props, throwing);
			return null;
		}
		const found = render(page, Searching);
		await waitFor(() => assert.ok(found.some((each) => each.done && each.error !== undefined)));
	});
});
