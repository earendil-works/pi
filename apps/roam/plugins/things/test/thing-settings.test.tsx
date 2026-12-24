// A thing's Settings face (`thing-settings.tsx`) in a page: the face is hidden while its parts load and shows
// whole, at the latest `DRAW_WAIT_MS` after it shows. A face whose row is located only after its other reads answered
// (the thing comes into the place later) still shows: its wait starts with the face (page audit, things.md React 2:
// it stayed hidden for good, its wait never started). The people list (Share's) gets no answer here, so Share never
// draws and the face shows at its deadline. Delete's question ended by Back while the delete is out (page audit round 2,
// things-b P1): the delete's answer then moves the page nowhere; a delete that takes the face with it (the thing gone)
// still ends on the place's Settings.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ShareList, type ThingId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { Settings, useAction, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { useState } from "react";
import { gone, present, worldPage } from "../../../test/world-page.tsx";

/** The thing's face as drawn: absent, hidden while drawing, or shown. */
function face(): "absent" | "drawing" | "shown" {
	const element = document.querySelector("[data-things-thing-settings]");
	if (element === null) return "absent";
	return element.hasAttribute("data-drawing") ? "drawing" : "shown";
}

describe("a thing's Settings face", () => {
	it("shows once its row is located after the rest answered", async () => {
		// Plan lives beside Team first.
		const { page, plan, beside } = await worldPage(
			// The document's page facet (its face shows Share), with the registries it contributes to.
			{
				as: "admin",
				builtIns: ["things", "markdown-documents", "mentions", "transcript", "preferences"],
			},
			async ({ pi, thing, place }) => {
				const beside = await place("Beside", pi);
				return { plan: await thing(DocumentKind, "Plan", beside), beside };
			},
		);
		page.render(<Settings target={{ kind: "thing", workspace: page.team, thing: plan }} />);
		// Not in the place yet: nothing to locate, no face.
		await page.loaded();
		assert.equal(face(), "absent");
		page.frames.gate(ShareList.name);
		await page.things.move({ from: beside, workspace: page.team, thing: plan });
		await waitFor(() => assert.equal(face(), "shown"));
		assert.ok(page.frames.held().length > 0, "the people still asked for");
		assert.ok(document.querySelector("[data-things-share-row]") === null, "Share not drawn");
		page.frames.release();
	});
});

/**
 * The thing's Settings; Ping deletes another thing and says when its answer is in: an answer the server sent before
 * has reached the page by then.
 */
function WithPing({
	workspace,
	thing,
	other,
}: {
	readonly workspace: WorkspaceId;
	readonly thing: ThingId;
	readonly other: ThingId;
}) {
	const held = useWorkspace(workspace, NO_READ);
	const move = held.kind === "ready" ? held.held.can.move : undefined;
	const action = useAction();
	const [pinged, setPinged] = useState(false);
	const ping = async () => {
		if (move === undefined) return;
		await action.run((ctx) => move.removeThing({ thing: other }, ctx));
		setPinged(true);
	};
	return (
		<>
			<button onClick={ping} type="button">
				Ping
			</button>
			{pinged ? <p>pinged</p> : null}
			<Settings target={{ kind: "thing", workspace, thing }} />
		</>
	);
}

const NO_READ = [] as const;

/** Plan's Settings with Ping, for an Admin of Team, Plan's delete asked about. */
async function asked() {
	const { page, plan, idea } = await worldPage({ as: "admin", builtIns: ["things"] }, async ({ thing }) => ({
		plan: await thing(DocumentKind, "Plan"),
		idea: await thing(DocumentKind, "Idea"),
	}));
	page.render(<WithPing other={idea} thing={plan} workspace={page.team} />);
	await present("[data-things-delete]");
	await page.loaded();
	await page.user.click(await present("[data-things-delete]"));
	await present("[data-things-confirm-go]");
	return { page, plan };
}

describe("a thing's Delete", () => {
	it("ended by Back while the delete is out, moves the page nowhere once it answers", async () => {
		const { page, plan } = await asked();
		// The delete is on its way to the server until the case lets it on, and what follows it until it is done.
		page.frames.gate("");
		await page.user.click(await present("[data-things-confirm-go]"));
		await waitFor(() => assert.equal(page.frames.held()[0]?.kind, "call"));
		const before = page.moves.length;
		history.back();
		await gone("[data-things-confirm]");
		page.frames.release(1);
		await waitFor(async () => assert.equal(await page.things.thing(plan), undefined, "Plan deleted"));
		page.frames.release();
		await page.user.click(page.screen.getByRole("button", { name: "Ping", hidden: true }));
		await page.screen.findByText("pinged");
		assert.deepEqual(page.moves.slice(before), [], "nothing opened after Back");
	});

	it("taking the face with it, ends on the place's Settings", async () => {
		const { page, plan } = await asked();
		const before = page.moves.length;
		await page.user.click(await present("[data-things-confirm-go]"));
		// The question leaves its entry as the face goes, then the place's Settings open.
		const opened = () =>
			page.moves.slice(before).some((move) => move.kind === "push" && move.to.endsWith("/settings"));
		await waitFor(() => assert.ok(opened(), "the place's Settings"));
		assert.equal(await page.things.thing(plan), undefined, "Plan deleted");
	});
});
