// The view's drop zone (`attach-drop.tsx`) in a page: files dragged over it while its composer can attach
// show the scrim; the composer ceasing to attach mid-drag takes the scrim away at the next drag event. Mentions
// dragged from this page's origin (`dragMentions`) show the mentions' scrim and go to the composer as chips, also when
// dropped on what the zone covers (the field, whose own capturing drop never sees them); mentions it can't read (from
// another origin) insert nothing and are left to the field. What a drag's data reads as is `mention-drag.test.tsx`'s.

import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import type { MentionPart, MentionTypeName } from "@earendil-works/pi-roam/v1/mentions";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type ComponentPage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { dragMentions } from "@earendil-works/pi-roam/v1/web/mentions";
import { waitFor } from "@testing-library/dom";
import { type DragData, drag, dragData } from "../../../test/drag-data.ts";
import { AttachDropZone } from "../attach-drop.tsx";
import type { ComposerHandle, ComposerSegment } from "../contract.web.ts";

/** A drag of files over `element`. */
const dragFiles = (element: Element) => drag(element, "dragover", dragData([new File(["a"], "a.txt")]));

/** A file's mention as the Files pane's rows drag it. */
const FILE: MentionPart = {
	kind: "mention",
	type: "pi.files.file" as MentionTypeName,
	subject: { machine: "m1", path: "/w/a.txt" },
	label: "a.txt",
};

/** A folder's mention as the Files pane's rows drag it. */
const FOLDER: MentionPart = { ...FILE, subject: { machine: "m1", path: "/w/src" }, label: "src/" };

/** No quote is made here. */
const NOTHING = () => {};

describe("the view's drop zone", () => {
	let page: ComponentPage;
	/** What the composer was given to insert, in order. */
	let inserted: (string | readonly ComposerSegment[])[];
	let handle: { current: ComposerHandle | null };

	beforeEach(async () => {
		inserted = [];
		handle = {
			current: { quote: NOTHING, attach: NOTHING, insert: (value) => void inserted.push(value), fill: NOTHING },
		};
		page = await componentPage({ builtIns: [] });
	});

	/** The zone drawn around a stand-in of the composer's field, which takes every drop it sees, as Elanor's does. */
	const drawn = async (): Promise<{
		readonly zone: Element;
		readonly field: Element;
		readonly fieldDrops: () => number;
	}> => {
		let drops = 0;
		page.render(
			<AttachDropZone to={handle}>
				<p data-inside="">transcript</p>
				<div
					data-field=""
					ref={(field) =>
						field?.addEventListener(
							"drop",
							() => {
								drops += 1;
							},
							{ capture: true },
						)
					}
				/>
			</AttachDropZone>,
		);
		const zone = await waitFor(() => {
			const found = document.querySelector("[data-attach-drop]");
			assert.ok(found !== null);
			return found;
		});
		const field = document.querySelector("[data-field]");
		assert.ok(field !== null);
		return { zone, field, fieldDrops: () => drops };
	};

	/** What the scrim shows: `undefined` when hidden, else what it takes. */
	const scrim = () => {
		const shown = document.querySelector("[data-attach-drop-scrim]");
		return shown?.hasAttribute("data-shown") ? shown.getAttribute("data-attach-drop-scrim") : undefined;
	};

	/** A drag carrying `mentions` as a row of this page puts them on it. */
	const carrying = (...mentions: MentionPart[]): DragData => {
		const data = dragData();
		dragMentions(data as DataTransfer, { from: ids.workspace("s1"), mentions }, "/w/a.txt");
		return data;
	};

	// Page audit round 2 (transcript-a P8): losing the attach part mid-drag left the scrim until a leave or a drop.
	it("drops its scrim once the composer no longer attaches", async () => {
		const { zone } = await drawn();
		dragFiles(zone);
		await waitFor(() => assert.equal(scrim(), "files"));
		handle.current = { quote: NOTHING, attach: undefined, insert: NOTHING, fill: NOTHING };
		dragFiles(zone);
		await waitFor(() => assert.equal(scrim(), undefined));
	});

	it("shows the mentions' scrim while mentions are dragged over, also where the composer can't attach", async () => {
		const { zone } = await drawn();
		handle.current = { quote: NOTHING, attach: undefined, insert: NOTHING, fill: NOTHING };
		drag(zone, "dragover", carrying(FILE));
		await waitFor(() => assert.equal(scrim(), "mentions"));
		assert.match(zone.textContent ?? "", /Drop to mention/);
		handle.current = null;
		drag(zone, "dragover", carrying(FILE));
		await waitFor(() => assert.equal(scrim(), undefined));
	});

	it("inserts dropped mentions as chips, a space between them, before the field sees the drop", async () => {
		const { field, fieldDrops } = await drawn();
		const data = carrying(FILE, FOLDER);
		drag(field, "dragover", data);
		await waitFor(() => assert.equal(scrim(), "mentions"));
		drag(field, "drop", data);
		await waitFor(() => assert.equal(scrim(), undefined));
		assert.equal(fieldDrops(), 0, "the field never saw the drop");
		assert.equal(inserted.length, 1);
		const value = inserted[0];
		assert.ok(value !== undefined && typeof value !== "string", "chips, not words");
		const [first, space, second] = value;
		assert.equal(space, " ");
		for (const [chip, mention] of [
			[first, FILE],
			[second, FOLDER],
		] as const) {
			assert.ok(typeof chip === "object", "a chip");
			assert.deepEqual({ kind: chip.kind, type: chip.type, subject: chip.subject, label: chip.label }, mention);
		}
		assert.notEqual(typeof first === "object" ? first.id : "", typeof second === "object" ? second.id : "");
	});

	it("leaves mentions dragged from another origin to the field, which inserts the drag's text", async () => {
		const { field, fieldDrops } = await drawn();
		const data = dragData();
		// The wire's type and shape (`mention-drag.ts`), as another Pi's page writes them.
		data.setData(
			"application/x-pi-mentions+json",
			JSON.stringify({ origin: "https://other.example", from: ids.workspace("s1"), mentions: [FILE] }),
		);
		drag(field, "drop", data);
		assert.equal(fieldDrops(), 1);
		assert.deepEqual(inserted, []);
	});
});
