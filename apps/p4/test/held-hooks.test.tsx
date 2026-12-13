// The page's holds as a component reads them (`useHeld`, `useThing`: `src/api/v1/web/held.ts`, `access.ts`), on page
// stand-ins: a read member with no value yet loads (never a failure per read), then the hold is ready with it; an
// unavailable hold keeps its identity over re-renders; a denial drops the data (no `held` while unavailable); a grant
// withdrawn reaches a `memo` child given `held.can`, while a tick still granted keeps its snapshot. Each case ends with the
// page's errors empty: an answer made anew per snapshot would loop React ("Maximum update depth exceeded").

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	constant,
	BACKGROUND_CONTEXT as context,
	type EpochMs,
	epochNow,
	type ListHandle,
	ordered,
} from "@earendil-works/p4/v1";
import { Note, type NoteId, NotesKind } from "@earendil-works/p4/v1/notes";
import { ids } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, pageStandIns, standIn, standInRows } from "@earendil-works/p4/v1/testing/page";
import { type Hold, useThing } from "@earendil-works/p4/v1/web";
import { waitFor } from "@testing-library/dom";
import { memo, useState } from "react";

const pi = ids.workspace("pi");
const notebook = ids.thing("plans", NotesKind);

/** The notebook's notes, the newest first. */
const NoteOrder = ordered(Note, { key: ["note"], order: ["writtenAt", "note"], direction: "desc" });

/** What the probe reads of the notebook: its list, a followed member. */
const LIST = ["list"] as const;

/** The notebook's hold as the probe reads it. */
type NotebookHold = Hold<typeof NotesKind.contract, typeof LIST>;

/** Every answer the probe got, in order, the renders of its `memo` child, and each render's Read snapshot. */
const seen = { answers: [] as NotebookHold[], writes: [] as boolean[], reads: [] as unknown[] };

/** The notebook held reading its list; a bump re-renders it with nothing changed. */
function Probe() {
	const hold = useThing(NotesKind, pi, notebook, LIST);
	const [bumps, setBumps] = useState(0);
	seen.answers.push(hold);
	if (hold.kind === "ready") seen.reads.push(hold.held.can.read);
	return (
		<section data-kind={hold.kind} data-rows={hold.kind === "ready" ? hold.held.data.list.rows.length : ""}>
			<button type="button" onClick={() => setBumps(bumps + 1)}>
				bump {bumps}
			</button>
			<Writes can={hold.kind === "ready" ? hold.held.can : undefined} />
		</section>
	);
}

/** A `memo` child given the hold's `can`: whether Write is there, each render recorded. */
const Writes = memo(function Writes({ can }: { readonly can: { readonly write?: object } | undefined }) {
	seen.writes.push(can?.write !== undefined);
	return <p data-write={String(can?.write !== undefined)} />;
});

/** The notebook's section. */
function shown(): HTMLElement {
	return document.querySelector("section")!;
}

describe("a hold as a component reads it", () => {
	let page: PageStandIns;

	beforeEach(async () => {
		seen.answers = [];
		seen.writes = [];
		seen.reads = [];
		const author = { kind: "server" } as const;
		const notes = standInRows("notes", NoteOrder, [
			{ note: "n1" as NoteId, text: "one", writtenAt: epochNow() as EpochMs, author },
		]);
		page = await pageStandIns(
			{
				tree: {
					workspace: pi,
					kind: ids.kind("pi.things.pi"),
					name: "Root",
					things: [{ thing: notebook, kind: NotesKind.name, name: "Plans", ticks: ["read", "write"] }],
				},
				serve: [
					notes,
					standIn(NotesKind, ({ self, answer }) => {
						let loaded: ListHandle<Note> | undefined;
						return {
							order: () => constant("newest"),
							list: () => {
								loaded = notes.list(self, "list", { first: 50 });
								return loaded.value;
							},
							more: (ctx) => loaded!.more(ctx),
							page: (args, ctx) => answer("page", args, ctx),
							add: (args, ctx) => answer("add", args, ctx),
							edit: (args, ctx) => answer("edit", args, ctx),
							remove: (args, ctx) => answer("remove", args, ctx),
							setOrder: (args, ctx) => answer("setOrder", args, ctx),
						};
					}),
				],
			},
			context,
		);
	});

	afterEach(() => page.close(context));

	it("a read member with no value yet loads, then the hold is ready with it", async () => {
		page.render(<Probe />);
		await waitFor(() => assert.equal(shown().dataset.rows, "1"));
		assert.deepEqual(
			seen.answers.filter((answer) => answer.kind === "failed"),
			[],
			"no read of a member without its value is a failure",
		);
		assert.deepEqual(page.errors, []);
	});

	it("an unavailable hold keeps its identity, and drops the data", async () => {
		page.render(<Probe />);
		await waitFor(() => assert.equal(shown().dataset.kind, "ready"));
		page.behavior.setTicks(notebook, []);
		await waitFor(() => assert.equal(shown().dataset.kind, "unavailable"));
		assert.equal(shown().dataset.rows, "", "nothing of the list shows once unavailable");
		const before = seen.answers.at(-1);
		for (let bump = 1; bump <= 3; bump++) {
			await page.user.click(page.screen.getByText(/^bump/));
			await waitFor(() => assert.ok(page.screen.queryByText(`bump ${bump}`) !== null));
		}
		const after = seen.answers.slice(seen.answers.indexOf(before!));
		assert.ok(
			after.every((answer) => answer === before),
			"every render after it got the same unavailable answer",
		);
		assert.deepEqual(page.errors, []);
	});

	it("a grant withdrawn reaches a memo child given held.can", async () => {
		page.render(<Probe />);
		await waitFor(() => assert.equal(document.querySelector("[data-write]")?.getAttribute("data-write"), "true"));
		page.behavior.setTicks(notebook, ["read"]);
		await waitFor(() => assert.equal(document.querySelector("[data-write]")?.getAttribute("data-write"), "false"));
		assert.equal(shown().dataset.kind, "ready", "Read still reads the list");
		const reads = new Set(seen.reads);
		assert.equal(reads.size, 1, "Read's snapshot stays the same object while Read stays granted");
		assert.deepEqual(page.errors, []);
	});
});
