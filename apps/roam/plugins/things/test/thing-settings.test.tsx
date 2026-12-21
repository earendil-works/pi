// A thing's Settings face (`thing-settings.tsx`) on page stand-ins: the face is hidden while its parts load and shows
// whole, at the latest `DRAW_WAIT_MS` after it shows. A face whose row is located only after its other reads answered
// (the thing comes into the place later) still shows: its wait starts with the face (page audit, things.md React 2:
// it stayed hidden for good, its wait never started). The people list (Share's) is not served here, so Share never
// draws and the face shows at its deadline. Delete's question ended by Back while the delete is out (page audit round 2,
// things-b P1): the delete's answer then moves the page nowhere; a delete that takes the face with it (the thing gone)
// still ends on the place's Settings.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { Settings, useAction, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { useState } from "react";

const pi = ids.workspace("pi");
const plan = ids.thing("plan");
const PLAIN = ids.kind("roam-test.plain");
const TARGET = { kind: "thing", workspace: pi, thing: plan } as const;

/** The thing's face as drawn: absent, hidden while drawing, or shown. */
function face(): "absent" | "drawing" | "shown" {
	const element = document.querySelector("[data-things-thing-settings]");
	if (element === null) return "absent";
	return element.hasAttribute("data-drawing") ? "drawing" : "shown";
}

describe("a thing's Settings face", () => {
	let page: PageStandIns;

	beforeEach(async () => {
		page = await pageStandIns(
			{ tree: { workspace: pi, kind: ids.kind("pi.things.pi"), name: "Root" }, builtIns: ["things"] },
			context,
		);
	});

	afterEach(() => page.close(context));

	it("shows once its row is located after the rest answered", async () => {
		page.render(<Settings target={TARGET} />);
		// Not in the place yet: nothing to locate, no face.
		await waitFor(() => assert.equal(face(), "absent"));
		page.behavior.setThings(pi, [{ thing: plan, kind: PLAIN, name: "Plan", ticks: ["read"] }]);
		await waitFor(() => assert.equal(face(), "shown"));
		assert.deepEqual(page.errors, []);
	});
});

const idea = ids.thing("idea");

/**
 * The thing's Settings; Ping deletes another thing and says when its answer is in: an answer the server sent before
 * has reached the page by then.
 */
function WithPing() {
	const held = useWorkspace(pi, NO_READ);
	const move = held.kind === "ready" ? held.held.can.move : undefined;
	const action = useAction();
	const [pinged, setPinged] = useState(false);
	const ping = async () => {
		if (move === undefined) return;
		await action.run((ctx) => move.removeThing({ thing: idea }, ctx));
		setPinged(true);
	};
	return (
		<>
			<button onClick={ping} type="button">
				Ping
			</button>
			{pinged ? <p>pinged</p> : null}
			<Settings target={TARGET} />
		</>
	);
}

const NO_READ = [] as const;

describe("a thing's Delete", () => {
	let page: PageStandIns;
	let answer = () => {};

	beforeEach(async () => {
		const first = new Promise<void>((resolve) => {
			answer = resolve;
		});
		page = await pageStandIns(
			{
				tree: {
					workspace: pi,
					kind: ids.kind("pi.things.pi"),
					name: "Root",
					things: [{ thing: plan, kind: PLAIN, name: "Plan", ticks: ["read"] }],
				},
				builtIns: ["things"],
				// Plan's delete waits for the test, then removes it from the place (the face goes with it); Ping's answers
				// at once.
				answers: async ({ method, args }) => {
					if (method !== "removeThing") return undefined;
					if ((args as { readonly thing: string }).thing !== plan) return null;
					await first;
					page.behavior.setThings(pi, []);
					return null;
				},
			},
			context,
		);
	});

	afterEach(() => page.close(context));

	it("ended by Back while the delete is out, moves the page nowhere once it answers", async () => {
		page.render(<WithPing />);
		await waitFor(() => assert.ok(document.querySelector("[data-things-delete]") !== null));
		await page.user.click(document.querySelector("[data-things-delete]")!);
		await waitFor(() => assert.ok(document.querySelector("[data-things-confirm-go]") !== null));
		await page.user.click(document.querySelector("[data-things-confirm-go]")!);
		await waitFor(() => assert.ok(page.log.calls.some(({ method }) => method === "removeThing")));
		const before = page.log.moves.length;
		page.back();
		await waitFor(() => assert.ok(document.querySelector("[data-things-confirm]") === null));
		answer();
		page.screen.getByRole("button", { name: "Ping", hidden: true }).click();
		await waitFor(() => assert.ok(page.screen.queryByText("pinged") !== null));
		assert.deepEqual(page.log.moves.slice(before), [], "nothing opened after Back");
		assert.deepEqual(page.errors, []);
	});

	it("taking the face with it, ends on the place's Settings", async () => {
		page.render(<WithPing />);
		await waitFor(() => assert.ok(document.querySelector("[data-things-delete]") !== null));
		await page.user.click(document.querySelector("[data-things-delete]")!);
		await waitFor(() => assert.ok(document.querySelector("[data-things-confirm-go]") !== null));
		const before = page.log.moves.length;
		await page.user.click(document.querySelector("[data-things-confirm-go]")!);
		answer();
		// The question leaves its entry as the face goes, then the place's Settings open.
		const opened = () =>
			page.log.moves.slice(before).some((move) => move.kind === "push" && move.to.endsWith("/settings"));
		await waitFor(() => assert.ok(opened(), "the place's Settings"));
		assert.deepEqual(page.errors, []);
	});
});
