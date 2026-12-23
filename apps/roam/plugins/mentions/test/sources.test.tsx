// The `@` list's own sources in a page of its own (`party-web.tsx`, `workspace-web.ts`, `things-web.ts`): a list that
// failed ends the source's part of the list with why (the suggestions' line instead of "Nothing found", and never a
// list waiting for a report that never comes); a place a chip added holds no list of the people's or the places'; a
// search that throws before it answers a promise ends its part with why, and one that starts over (another `search`:
// it looks elsewhere now) says nothing found yet before the page's effects run, so before a paint or a key
// (`mention-search.ts`).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type JsonValue, RolePlaces } from "@earendil-works/pi-roam/v1";
import { type ComponentPage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import { type ComponentType, useEffect } from "react";
import type { Found, SourceProps } from "../contract.web.ts";
import { useMentionSearch } from "../mention-search.ts";
import { PartySource } from "../party-web.tsx";
import { WorkspaceSource } from "../workspace-web.ts";

/** The people list's contract (`ShareList`, the things layer's), by its name as `refuseHolds` takes it. */
const SHARE_LIST = { name: "pi.things.share-list" };

/** Anna's page, an Editor in Team, the holds of `failing` (a contract) refused. */
async function opened(failing?: { readonly name: string }, expectErrors?: string): Promise<ComponentPage> {
	const page = await componentPage({
		builtIns: ["things"],
		...(expectErrors === undefined ? {} : { expectErrors }),
	});
	if (failing !== undefined) page.calls.refuseHolds(failing, "the list broke");
	return page;
}

/** Renders `Source` for query `q` in Team (its own place unless `base` is false), keeping what it reported. */
function render<R extends JsonValue>(
	page: ComponentPage,
	Source: ComponentType<SourceProps<R>>,
	base = true,
): Found<R>[] {
	const found: Found<R>[] = [];
	const report = (each: Found<R>) => found.push(each);
	page.render(
		<Source
			query="te"
			where={{ workspace: page.team }}
			scope={{ workspace: page.team }}
			base={base}
			purpose="insert"
			report={report}
		/>,
	);
	return found;
}

describe("the @ list's own sources", () => {
	// Page audit round 2 (auth-small-2 P2): a failed people list reported nothing found, done, with no word.
	it("people: a failed list says why", async () => {
		const page = await opened(SHARE_LIST);
		const found = render(page, PartySource);
		await waitFor(() => assert.ok(found.some((each) => each.done && each.error !== undefined)));
	});

	// Page audit round 2 (auth-small-2 P1, P2): failed kinds or places reported nothing, so the list waited for good,
	// or nothing found with no word.
	it("workspaces: a failed list says why", async () => {
		const page = await opened(RolePlaces);
		const found = render(page, WorkspaceSource);
		await waitFor(() => assert.ok(found.some((each) => each.done && each.error !== undefined)));
	});

	// Page audit round 2 (auth-small-2 P3): every place a chip added mounted the people's and the places' readers.
	it("a place a chip added holds no list and finds nothing", async () => {
		const page = await opened();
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
		const page = await opened(undefined, "the case's search throws");
		const throwing = (): Promise<never> => {
			throw new Error("no search here");
		};
		function Searching(props: SourceProps<JsonValue>) {
			useMentionSearch(props, throwing);
			return null;
		}
		const found = render(page, Searching);
		await waitFor(() => assert.ok(found.some((each) => each.done && each.error !== undefined)));
		assert.ok(
			page.errors.length > 0 && page.errors.every((error) => String(error).includes("no search here")),
			"the search's failure told, and nothing else",
		);
	});

	it("a search that starts over says nothing found yet before the page's effects", async () => {
		const page = await opened();
		// What happened, in order: a report of the search's, or the effects of a part drawn before it.
		const log: string[] = [];
		function Effects() {
			useEffect(() => void log.push("effects"));
			return null;
		}
		function Searching(props: SourceProps<JsonValue> & { readonly search: () => Promise<never> }) {
			useMentionSearch(props, props.search);
			return null;
		}
		const report = (each: Found<JsonValue>) => void log.push(each.done ? "done" : "nothing yet");
		const drawn = (search: () => Promise<never>) => (
			<>
				<Effects />
				<Searching
					base
					purpose="insert"
					query="te"
					report={report}
					scope={{ workspace: page.team }}
					search={search}
					where={{ workspace: page.team }}
				/>
			</>
		);
		page.render(drawn(() => new Promise(() => undefined)));
		await waitFor(() => assert.ok(log.includes("effects") && log.includes("nothing yet"), "drawn"));
		log.length = 0;
		// Another search for the same query: the folder it looks in changed.
		page.render(drawn(() => new Promise(() => undefined)));
		await waitFor(() => assert.ok(log.includes("effects") && log.includes("nothing yet"), "drawn again"));
		assert.equal(log[0], "nothing yet", "reported before the page's effects");
	});
});
