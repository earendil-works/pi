// Make group (`make-group.tsx`) on page stand-ins (page audit, things.md React 3 and Chord "errors swallowed"): Make
// makes the group, gives it its role here, then opens its page while the sheet is open (taking its entry); Back while the role
// is out closes the sheet and opens nothing, the role still given; a refused role leaves the group made, the sheet
// saying why and linking to the group's page instead of Make, so it is never made twice.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type GroupId } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns, type StandInCall } from "@earendil-works/pi-roam/v1/testing/page";
import { useAction, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { useState } from "react";
import { MakeGroup } from "../make-group.tsx";

const pi = ids.workspace("pi");
const kids = "kids" as GroupId;
const NO_READ = [] as const;

/**
 * Make group's sheet, until it closes; Ping makes a call of its own and says when its answer is in: an answer the
 * server sent before has reached the page by then.
 */
function Opened() {
	const [open, setOpen] = useState(true);
	const [pinged, setPinged] = useState(false);
	const held = useWorkspace(pi, NO_READ);
	const share = held.kind === "ready" ? held.held.can.share : undefined;
	const action = useAction();
	const ping = async () => {
		if (share === undefined) return;
		await action.run((ctx) => share.setPrivate({ private: false }, ctx));
		setPinged(true);
	};
	return (
		<>
			<button onClick={ping} type="button">
				Ping
			</button>
			{pinged ? <p>pinged</p> : null}
			{open ? <MakeGroup onClose={() => setOpen(false)} workspace={pi} /> : <p>closed</p>}
		</>
	);
}

/** Opens Pi's stand-in page, the person an Admin there, with `answers` for its calls. */
function opened(answers: (call: StandInCall) => unknown): Promise<PageStandIns> {
	return pageStandIns(
		{
			tree: { workspace: pi, kind: ids.kind("pi.things.pi"), name: "Root", ticks: ["share"] },
			builtIns: ["things"],
			answers,
		},
		context,
	);
}

/** Make, once the sheet offers it. */
async function make(page: PageStandIns): Promise<void> {
	const go = await page.screen.findByRole("button", { name: "Make" });
	await waitFor(() => assert.equal(go.hasAttribute("disabled"), false));
	await page.user.click(go);
}

describe("Make group", () => {
	let page: PageStandIns | undefined;
	afterEach(() => page?.close(context));

	it("makes the group, gives it its role here and opens its page", async () => {
		page = await opened(({ method }) => (method === "makeGroup" ? kids : method === "setRole" ? null : undefined));
		page.render(<Opened />);
		await page.screen.findByRole("button", { name: "Make" });
		const before = page.log.moves.length;
		await make(page);
		await waitFor(() => assert.equal(page!.log.moves.length, before + 1));
		// The sheet's entry taken: Back lands where the person was.
		assert.deepEqual(page.log.moves.slice(before), [{ kind: "replace", to: `/at/w/${pi}/g/${kids}` }]);
		assert.deepEqual(page.errors, []);
	});

	it("after Back while the role is out, opens nothing; the role is still given", async () => {
		let give = () => {};
		const given = new Promise<void>((resolve) => {
			give = resolve;
		});
		page = await opened(async ({ method }) => {
			if (method === "makeGroup") return kids;
			if (method === "setPrivate") return null;
			if (method === "setRole") {
				await given;
				return null;
			}
			return undefined;
		});
		page.render(<Opened />);
		await make(page);
		await waitFor(() => assert.ok(page!.log.calls.some(({ method }) => method === "setRole")));
		const before = page.log.moves.length;
		page.back();
		await page.screen.findByText("closed");
		give();
		// A call made after the role's answer was sent: its answer reaches the page after it.
		await page.user.click(page.screen.getByRole("button", { name: "Ping" }));
		await page.screen.findByText("pinged");
		assert.deepEqual(page.log.moves.slice(before), [], "nothing opened after Back");
		assert.deepEqual(page.errors, []);
	});

	it("a refused role leaves the group made: the sheet says why and links to it, no second Make", async () => {
		page = await opened(({ method }) => (method === "makeGroup" ? kids : undefined));
		page.render(<Opened />);
		await make(page);
		await waitFor(() => assert.ok(document.querySelector("[data-error-line]") !== null));
		assert.ok(page.screen.queryByRole("button", { name: "Make" }) === null, "no second Make");
		const href = document.querySelector(`[data-things-make-group-made="${kids}"]`)?.getAttribute("href");
		assert.ok(href?.includes(`/g/${kids}`), "a link to the group's page");
		assert.deepEqual(
			page.log.calls.map(({ method }) => method),
			["makeGroup", "setRole"],
		);
		assert.deepEqual(page.errors, []);
	});
});
