// The moves of a session's area (`area-moves.ts`) on page stand-ins, over a route of the test's own: a view the address
// focuses that the stored area lacks is written into it, and a view shown as the area mounts (`seen`, its passive
// effect) composes with that write (page audit round 2, coding D6: the frame's write of the address's area ran after
// the view's `seen` and put the view's unseen mark back).

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { DESKTOP } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/p4/v1/testing/page";
import { useHostedRoute } from "@earendil-works/p4/v1/web";
import type { SessionPart } from "@earendil-works/p4/v1/web/transcript";
import { waitFor } from "@testing-library/dom";
import { useEffect, useState } from "react";
import { codingRoute } from "../app-route.ts";
import { type AreaGrid, FRESH_AREA, openView, paneOfView } from "../area-grid.ts";
import { type AreaActions, useAreaMoves } from "../area-moves.ts";
import { messages } from "../messages.ts";
import type { SidePart } from "../session-parts.ts";

let page: PageStandIns | undefined;

afterEach(async () => {
	await page?.close(context);
	page = undefined;
});

/** A side entry named `part`, placed `placement` the first time. */
function entry(part: string, placement: SidePart["placement"]): SidePart {
	const made: SessionPart = {
		slot: "side",
		part,
		title: messages.message("chat"),
		icon: () => null,
		component: () => null,
		pieceOf: () => [],
		placement,
		opens: "toggle",
	};
	return made as SidePart;
}

const X = { kind: "part", part: "acme.x", piece: [] } as const;
const Y = { kind: "part", part: "acme.y", piece: [] } as const;
const ENTRIES = [entry(X.part, "beside"), entry(Y.part, "below")];

/** The stored area as the test sees it after each write. */
let stored: AreaGrid = FRESH_AREA;

/** A view shown as the area mounts: no longer unseen (as the area's views say on their first show). */
function Shown({ act, pane }: { readonly act: AreaActions; readonly pane: ReturnType<typeof paneOfView> }) {
	useEffect(() => act.seen(pane), [act, pane]);
	return null;
}

/** The area at the address `~side/acme.y`, its stored area starting at `start`, X shown. */
function Area({ start }: { readonly start: AreaGrid }) {
	const [piece, setPiece] = useState<readonly string[]>(["~side", Y.part]);
	const route = useHostedRoute(codingRoute, piece, setPiece);
	const [grid, setGrid] = useState(start);
	const set = (next: AreaGrid) => {
		stored = next;
		setGrid(next);
	};
	const moves = useAreaMoves(route, null, ENTRIES, [grid, set, () => {}]);
	return <Shown act={moves.act} pane={paneOfView(X)} />;
}

describe("the area's moves", () => {
	it("keeps a view seen as the area mounts at an address focusing a view the stored area lacks", async () => {
		// X opened without the focus (unseen), Y not open: the address names Y.
		const start = openView(FRESH_AREA, X, { focus: false, focusedGroup: undefined });
		assert.deepEqual(start.unseen, [paneOfView(X)]);
		stored = start;
		page = await pageStandIns({ viewport: DESKTOP }, context);
		page.render(<Area start={start} />);
		await waitFor(() => assert.ok(stored.views[paneOfView(Y)] !== undefined, "Y written into the stored area"));
		// The mount's effects and the renders they cause are done after two macrotask turns.
		for (let turn = 0; turn < 2; turn++) await new Promise((settle) => setImmediate(settle));
		assert.deepEqual(stored.unseen, [], "X seen, its mark not written back");
		assert.ok(stored.views[paneOfView(Y)] !== undefined, "Y kept");
	});
});
