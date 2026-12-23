// What moving a workspace to one destination would take, as the move dialog reads it (`useMoveRead`, target §8; page
// audit round 2, base-things M3): the destination's `MovePreview` held and live, the move options' offers read once per
// choice of a destination, ready only with both; a destination chosen again (A, B, A) shows nothing of its earlier
// reading's offers, so Move is never enabled with options read for another choice. In a page: a real place
// and its real preview, the options by a page facet whose offers wait until the test lets each go.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { defineFacet, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { Place } from "@earendil-works/pi-roam/v1/testing";
import { moveOption } from "@earendil-works/pi-roam/v1/web";
import { useMoveRead } from "@earendil-works/pi-roam/v1/web/kit";
import { waitFor } from "@testing-library/dom";
import { useState } from "react";
import { BY, worldPage } from "./world-page.tsx";

/** The owner's page with the option `facet`, on Parent (in Pi) > Moved, the place moved, and A and B to move it to. */
async function opened(facet: ReturnType<typeof defineFacet>) {
	const { page, ...at } = await worldPage(
		{ as: "owner", builtIns: [], facets: [{ name: "move-options", facet }] },
		async ({ pi, place }) => {
			const parent = await place("Parent", pi);
			return { parent, moved: await place("Moved", parent), a: await place("A", pi), b: await place("B", pi) };
		},
	);
	const moved = { moving: "workspace", parent: at.parent, workspace: at.moved, kind: Place.name } as const;
	return { page, ...at, moved };
}

describe("a move's read for one destination", () => {
	it("waits for both the live report and the offers read for this choice; A, B, A shows nothing of A's first reading", async () => {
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
		const { page, parent, a, b, moved } = await opened(options);
		function Probe() {
			const [to, setTo] = useState<WorkspaceId>();
			const read = useMoveRead(moved, to);
			const text =
				read.kind === "ready"
					? `${read.report.things.length} ${read.offers.map(({ label }) => label.key).join()}`
					: read.kind;
			return (
				<>
					<button onClick={() => setTo(a)} type="button">
						A
					</button>
					<button onClick={() => setTo(b)} type="button">
						B
					</button>
					<p data-read="">{text}</p>
				</>
			);
		}
		page.render(<Probe />);
		const text = () => document.querySelector("[data-read]")?.textContent;
		const choose = async (to: string) => page.user.click(await page.screen.findByText(to));
		await choose("A");
		await waitFor(() => assert.equal(asked.length, 1));
		assert.equal(text(), "loading", "A's offers not read yet");
		asked[0]!.answer();
		await waitFor(() => assert.equal(text(), `0 ${a}#1`));
		await choose("B");
		await waitFor(() => assert.equal(asked.length, 2));
		await choose("A");
		await waitFor(() => assert.equal(asked.length, 3));
		assert.equal(text(), "loading", "no earlier reading's offers once A is chosen again");
		asked[2]!.answer();
		await waitFor(() => assert.equal(text(), `0 ${a}#3`));
		// B's read, aborted by the choice of A, shows nothing when it answers (its answer settles in microtasks, before
		// the report's next change crosses the link).
		asked[1]!.answer();
		// The report is live: a change while held shows with the same offers.
		const document_ = (name: string) =>
			page.things.make({ kind: DocumentKind.name, workspace: parent, name, input: {}, by: BY });
		await document_("One");
		await waitFor(() => assert.equal(text(), `1 ${a}#3`, "the aborted read of B shows nothing"));
		await document_("Two");
		await waitFor(() => assert.equal(text(), `2 ${a}#3`, "the aborted read of B shows nothing"));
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
		const { page, a, moved } = await opened(options);
		function Probe() {
			const read = useMoveRead(moved, a);
			return <p data-read={read.kind}>{read.kind === "failed" ? read.error : ""}</p>;
		}
		page.render(<Probe />);
		await waitFor(() => assert.ok(document.querySelector('[data-read="failed"]'), "the offers' failure"));
		// The read member's use is checked as the hold is given back: a member read and never used fails the case then.
		page.render(null);
	});
});
