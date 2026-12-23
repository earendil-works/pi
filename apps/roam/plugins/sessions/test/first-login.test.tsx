// The first-login ask (`first-login.tsx`) in a page: an ask made at one place never shows at the next before
// that place answered (its list still incomplete), and a model list that failed says so instead of an ask.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { SessionModels } from "@earendil-works/pi-roam/v1/providers";
import { useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { useState } from "react";
import { present, worldPage } from "../../../test/world-page.tsx";
import { FirstLogin } from "../first-login.tsx";

const NO_READ = [] as const;

/** Keep B's own hold ready: the only answer missing on the move must be its model list. */
function Moving({ a, b }: { readonly a: WorkspaceId; readonly b: WorkspaceId }) {
	const [at, setAt] = useState(a);
	const hold = useWorkspace(b, NO_READ);
	return (
		<>
			<button data-move="" onClick={() => setAt(b)} disabled={hold.kind !== "ready"} type="button">
				Move
			</button>
			<FirstLogin workspace={at} />
		</>
	);
}

const asking = () => document.querySelector("[data-sessions-first-login]") !== null;

describe("the first-login ask", () => {
	async function opened() {
		const { page, a, b } = await worldPage({ as: "editor", builtIns: ["things"] }, async ({ place }) => ({
			a: await place("A"),
			b: await place("B"),
		}));
		page.render(<Moving a={a} b={b} />);
		await waitFor(() => assert.ok(asking()));
		await page.loaded();
		return page;
	}

	// Page audit round 2 (sessions-subagents-1 P4): "asked" outlived its place, so B showed A's ask before B answered.
	it("shows no ask at the next place before that place's list answered", async () => {
		const page = await opened();
		page.frames.gate(SessionModels.name);
		await page.user.click(await present("[data-move]:enabled"));
		await waitFor(() => assert.ok(page.frames.held().length > 0, "B's models asked for"));
		await waitFor(() => assert.ok(!asking(), "no ask at B"));
		page.frames.release();
		await waitFor(() => assert.ok(asking(), "B's own ask"));
	});

	// P5: a list that failed drew nothing.
	it("says why the model list failed", async () => {
		const page = await opened();
		page.calls.refuseHolds(SessionModels, "the model list is broken");
		await page.user.click(await present("[data-move]:enabled"));
		assert.equal((await present("[data-error-line]")).textContent, "the model list is broken");
		assert.ok(!asking());
	});
});
