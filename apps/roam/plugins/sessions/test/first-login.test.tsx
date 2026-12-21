// The first-login ask (`first-login.tsx`) on page stand-ins: an ask made at one place never shows at the next before
// that place answered (its list still incomplete), and a model list that failed says so instead of an ask.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { allow, constant, BACKGROUND_CONTEXT as context, ordered, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { ListedProvider, SessionModels } from "@earendil-works/pi-roam/v1/providers";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns, type StandIn, standInRows } from "@earendil-works/pi-roam/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { useState } from "react";
import { FirstLogin } from "../first-login.tsx";

const pi = ids.workspace("pi");
const a = ids.workspace("a");
const b = ids.workspace("b");

/** The models a new session's agents get: at A none (complete), at B none yet (incomplete), elsewhere a failure. */
const MODELS: StandIn = {
	serve: (host) => {
		const listed = standInRows("listed", ordered(ListedProvider, { key: ["provider"], order: ["at"] }), []);
		listed.serve(host);
		host.serve(
			SessionModels,
			({ workspace }, _principal, _admitted, self) => {
				if (workspace !== a && workspace !== b) throw new Error("the model list is broken");
				return {
					complete: constant(workspace === a),
					providers: constant([]),
					listed: listed.list(self, "listed").value,
					definition: async () => null,
					list: async () => [],
					typed: async () => [],
				};
			},
			{ admit: () => constant(allow({})) },
		);
	},
};

/** The ask at A, then (a press) at `next`. */
function Moving({ next }: { readonly next: WorkspaceId }) {
	const [at, setAt] = useState(a);
	return (
		<>
			<button data-move="" onClick={() => setAt(next)} type="button" />
			<FirstLogin workspace={at} />
		</>
	);
}

const asking = () => document.querySelector("[data-sessions-first-login]") !== null;

describe("the first-login ask", () => {
	let page: PageStandIns | undefined;
	afterEach(() => page?.close(context));

	async function opened(): Promise<PageStandIns> {
		return pageStandIns(
			{
				builtIns: ["things"],
				tree: {
					workspace: pi,
					kind: ids.kind("pi.things.pi"),
					name: "Pi",
					children: [
						{ workspace: a, kind: ids.kind("pi.things.folder"), name: "A" },
						{ workspace: b, kind: ids.kind("pi.things.folder"), name: "B" },
						{ workspace: ids.workspace("c"), kind: ids.kind("pi.things.folder"), name: "C" },
					],
				},
				serve: [MODELS],
			},
			context,
		);
	}

	// Page audit round 2 (sessions-subagents-1 P4): "asked" outlived its place, so B showed A's ask before B answered.
	it("shows no ask at the next place before that place's list answered", async () => {
		page = await opened();
		page.render(<Moving next={b} />);
		await waitFor(() => assert.ok(asking()));
		await page.user.click(document.querySelector<HTMLElement>("[data-move]")!);
		await waitFor(() => assert.ok(!asking(), "no ask at B"));
		assert.deepEqual(page.errors, []);
	});

	// P5: a list that failed drew nothing.
	it("says why the model list failed", async () => {
		page = await opened();
		page.render(<Moving next={ids.workspace("c")} />);
		await waitFor(() => assert.ok(asking()));
		await page.user.click(document.querySelector<HTMLElement>("[data-move]")!);
		await waitFor(() => assert.ok(document.querySelector("[data-error-line]") !== null));
		assert.ok(!asking());
	});
});
