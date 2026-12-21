// What moving a workspace to one destination would take, as the move dialog reads it (`useMoveRead`, target §8; page
// audit round 2, base-things M3): the destination's `MovePreview` held and live, the move options' offers read once per
// choice of a destination, ready only with both; a destination chosen again (A, B, A) shows nothing of its earlier
// reading's offers, so Move is never enabled with options read for another choice. On page stand-ins: the preview
// served by a `StandIn` of the test's own over a value it sets, the options by a page facet whose offers wait until the
// test lets each go. Run with `node --import @earendil-works/pi-roam/v1/testing/page`.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
	allow,
	constant,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	MovePreview,
	type MoveReport,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { ids, Place } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns, standInValue } from "@earendil-works/pi-roam/v1/testing/page";
import { moveOption } from "@earendil-works/pi-roam/v1/web";
import { useMoveRead } from "@earendil-works/pi-roam/v1/web/kit";
import { waitFor } from "@testing-library/dom";
import { useState } from "react";

let page: PageStandIns | undefined;

afterEach(async () => {
	await page?.close(context);
	page = undefined;
});

const PARENT = ids.workspace("parent");
const A = ids.workspace("a");
const B = ids.workspace("b");

/** The move read: Moved, a place right below Parent. */
const MOVED = { moving: "workspace", parent: PARENT, workspace: ids.workspace("moved"), kind: Place.name } as const;

/** A report taking nothing, but for `unseenThings` things the reader doesn't see. */
const report = (unseenThings: number): MoveReport => ({
	things: [],
	unseenThings,
	parties: [],
	unseenParties: 0,
	groupUses: { roles: 0, invites: 0 },
	choices: [],
	archivedLeftOut: false,
});

describe("a move's read for one destination", () => {
	it("waits for both the live report and the offers read for this choice; A, B, A shows nothing of A's first reading", async () => {
		const shown = standInValue(report(0));
		// Each offer asked, in order: its destination and the way to let it answer (its label key `<to>#<n>`).
		const asked: { readonly to: WorkspaceId; readonly answer: () => void }[] = [];
		const options = defineFacet((_host, self) =>
			moveOption(self, {
				kinds: [Place.name],
				offer: async ({ to }) => {
					const key = `${to}#${asked.length + 1}`;
					const gate = Promise.withResolvers<void>();
					asked.push({ to, answer: gate.resolve });
					await gate.promise;
					return { label: { namespace: "test", key, params: [] }, byDefault: true, run: async () => {} };
				},
			}),
		);
		page = await pageStandIns(
			{
				facets: [{ name: "move-options", facet: options }],
				serve: [
					{
						serve: (host) =>
							host.serve(
								MovePreview,
								(_params, _principal, _admitted, self) => ({ report: shown.watch(self) }),
								{ admit: () => constant(allow({})) },
							),
					},
				],
			},
			context,
		);
		function Probe() {
			const [to, setTo] = useState<WorkspaceId>();
			const read = useMoveRead(MOVED, to);
			const text =
				read.kind === "ready"
					? `${read.report.unseenThings} ${read.offers.map(({ label }) => label.key).join()}`
					: read.kind;
			return (
				<>
					<button onClick={() => setTo(A)} type="button">
						A
					</button>
					<button onClick={() => setTo(B)} type="button">
						B
					</button>
					<p data-read="">{text}</p>
				</>
			);
		}
		page.render(<Probe />);
		const text = () => document.querySelector("[data-read]")?.textContent;
		const choose = async (to: string) => page!.user.click(await page!.screen.findByText(to));
		await choose("A");
		await waitFor(() => assert.equal(asked.length, 1));
		assert.equal(text(), "loading", "A's offers not read yet");
		asked[0]!.answer();
		await waitFor(() => assert.equal(text(), `0 ${A}#1`));
		await choose("B");
		await waitFor(() => assert.equal(asked.length, 2));
		await choose("A");
		await waitFor(() => assert.equal(asked.length, 3));
		assert.equal(text(), "loading", "no earlier reading's offers once A is chosen again");
		asked[2]!.answer();
		await waitFor(() => assert.equal(text(), `0 ${A}#3`));
		// B's read, aborted by the choice of A, shows nothing when it answers (its answer settles in microtasks, before
		// the report's next change crosses the link).
		asked[1]!.answer();
		// The report is live: a change while held shows with the same offers.
		shown.set(report(2));
		await waitFor(() => assert.equal(text(), `2 ${A}#3`, "the aborted read of B shows nothing"));
		shown.set(report(3));
		await waitFor(() => assert.equal(text(), `3 ${A}#3`, "the aborted read of B shows nothing"));
		assert.deepEqual(page.errors, []);
	});

	// M2b review (Astra should): a failed offer answered before the report was taken left the read member unused.
	it("answers an offer's failure with the report it read used, whatever the offers do", async () => {
		const options = defineFacet((_host, self) =>
			moveOption(self, {
				kinds: [Place.name],
				offer: async () => {
					throw new Error("an offer failed");
				},
			}),
		);
		page = await pageStandIns(
			{
				facets: [{ name: "move-options", facet: options }],
				serve: [
					{
						serve: (host) =>
							host.serve(MovePreview, () => ({ report: constant(report(0)) }), {
								admit: () => constant(allow({})),
							}),
					},
				],
			},
			context,
		);
		function Probe() {
			const read = useMoveRead(MOVED, A);
			return <p data-read={read.kind}>{read.kind === "failed" ? read.error : ""}</p>;
		}
		page.render(<Probe />);
		await waitFor(() => assert.ok(document.querySelector('[data-read="failed"]'), "the offers' failure"));
		// The read member's use is checked as the hold is given back: a member read and never used fails the close.
		const closing = page;
		page = undefined;
		await closing.close(context);
	});
});
