// What a page stand-in's page sends its server (`PageStandIns.frames`, `testing/page/frames.ts`): every frame the
// page's end of the link sends, read as the browser driver reads a socket's (holds with their id, contract and params,
// a follow of a hold's id when a reader of more members joins it), in the order sent; and the gate: from the first
// frame naming its text on, every frame is held back in order, so the hold it names stays loading on the page, until
// `release` sends them (all, or the first `count`).

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { useState } from "react";

const pi = ids.workspace("pi");
const webshop = ids.workspace("webshop");

/** What the place reads: its info. */
const INFO = ["info"] as const;

/** A place's name once its hold is ready, else how it stands. */
function Place({ workspace }: { readonly workspace: WorkspaceId }) {
	const held = useWorkspace(workspace, INFO);
	return <p data-place={workspace}>{held.kind === "ready" ? held.held.data.info.name : held.kind}</p>;
}

/** What the second reader reads: the places below. */
const CHILDREN = ["children"] as const;

/** How many places are below `workspace`, once its hold is ready. */
function Below({ workspace }: { readonly workspace: WorkspaceId }) {
	const held = useWorkspace(workspace, CHILDREN);
	return <p data-below={workspace}>{held.kind === "ready" ? held.held.data.children.rows.length : held.kind}</p>;
}

/** The place `pi`, and once the button is pressed a reader of its children beside it. */
function Joined() {
	const [joined, setJoined] = useState(false);
	return (
		<>
			<button type="button" onClick={() => setJoined(true)}>
				join
			</button>
			<Place workspace={pi} />
			{joined ? <Below workspace={pi} /> : null}
		</>
	);
}

/** What the place `workspace` shows now. */
const shown = (workspace: WorkspaceId) => document.querySelector(`[data-place="${workspace}"]`)?.textContent;

describe("a page stand-in's frames", () => {
	let page: PageStandIns | undefined;
	afterEach(() => page?.close(context));

	async function open(): Promise<PageStandIns> {
		page = await pageStandIns(
			{
				tree: {
					workspace: pi,
					kind: ids.kind("pi.things.pi"),
					name: "Root",
					children: [{ workspace: webshop, kind: ids.kind("pi.coding.project"), name: "webshop" }],
				},
			},
			context,
		);
		return page;
	}

	it("records a hold with its contract and params, and a follow of its id when a reader of more joins it", async () => {
		const opened = await open();
		const before = opened.frames.sent().length;
		opened.render(<Joined />);
		await waitFor(() => assert.equal(shown(pi), "Root"));
		assert.ok(opened.frames.sent().length > before, "frames since the start");
		const holds = opened.frames.holds().filter(({ contract }) => contract === "pi.things.workspace");
		assert.equal(holds.length, 1, "one hold of the place");
		await opened.user.click(opened.screen.getByRole("button", { name: "join" }));
		await waitFor(() => assert.equal(document.querySelector(`[data-below="${pi}"]`)?.textContent, "1"));
		assert.ok(
			opened.frames.sent().some((frame) => frame.kind === "follow" && frame.id === holds[0]!.id),
			"a follow of the place's hold",
		);
		assert.equal(
			opened.frames.holds().filter(({ contract }) => contract === "pi.things.workspace").length,
			1,
			"no second hold",
		);
	});

	it("holds back the frames from the first naming the gate's text on: the hold stays loading until released", async () => {
		const opened = await open();
		opened.frames.gate(webshop);
		opened.render(<Place workspace={webshop} />);
		await waitFor(() => assert.ok(opened.frames.held().some((frame) => frame.kind === "hold")));
		const [held] = opened.frames.held();
		assert.equal(held?.kind === "hold" && held.params.includes(webshop), true, "the place's hold held back");
		assert.equal(shown(webshop), "loading");
		assert.equal(
			opened.frames.holds().some(({ params }) => params.includes(webshop)),
			false,
			"not sent while held",
		);
		opened.frames.release();
		await waitFor(() => assert.equal(shown(webshop), "webshop"));
		assert.deepEqual(opened.frames.held(), [], "nothing held once released");
	});

	it("releases the first `count` held frames, holding back the rest and every frame after them", async () => {
		const opened = await open();
		opened.frames.gate("");
		opened.render(
			<>
				<Place workspace={pi} />
				<Place workspace={webshop} />
			</>,
		);
		await waitFor(() => assert.ok(opened.frames.held().filter((frame) => frame.kind === "hold").length >= 2));
		const held = opened.frames.held().length;
		opened.frames.release(1);
		assert.equal(opened.frames.held().length, held - 1, "one sent, the rest still held");
		opened.frames.release();
		await waitFor(() => assert.equal(shown(webshop), "webshop"));
		await waitFor(() => assert.equal(shown(pi), "Root"));
	});
});
