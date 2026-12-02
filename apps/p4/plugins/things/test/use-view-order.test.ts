// The view order's hooks (`use-view-order.ts`), their signatures as callers use them, a type test (`npm run check`
// compiles it; the page host's browser tests run them): a target's pick is a `ViewPick`, home's a `HomeShowing`, and
// an owner of either kind (`ViewOwner`, what the page host asks with) may be passed, its answer told apart by its tag.

import assert from "node:assert/strict";
import { it } from "node:test";
import "@earendil-works/p4/v1";
import type { Target } from "@earendil-works/p4/v1/web";
import { useViewOrder, type ViewOwner, type ViewPick } from "../use-view-order.ts";
import type { HomeShowing } from "../view-order.ts";

/** A target's pick (never called: the type check is the test). */
function targetPick(target: Target): ViewPick {
	return useViewOrder(target, { where: "page" });
}

/** Home's pick. */
function homePick(): HomeShowing {
	return useViewOrder({ kind: "home" }, { where: "page" });
}

/** Either's, narrowed on its tag: a target's view or home's shown one. */
function eitherPick(owner: ViewOwner): string | undefined {
	const pick = useViewOrder(owner, { where: "page", asked: "a.view" });
	switch (pick.kind) {
		case "view":
			return pick.shown.entry.view;
		case "shown":
			return pick.entry.view;
		default:
			return undefined;
	}
}

/** Home's answer is no target's pick. */
function wrongPick(): ViewPick {
	// @ts-expect-error home's `shown` is not one of `ViewPick`'s tags
	return useViewOrder({ kind: "home" }, { where: "page" });
}

it("types a target's pick, home's, and an owner's of either kind", () => {
	assert.deepEqual(
		[targetPick, homePick, eitherPick, wrongPick].map((hook) => typeof hook),
		["function", "function", "function", "function"],
	);
});
