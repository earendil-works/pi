// The chrome's thing fixtures (test code, `plugins/chrome/test/`): an interface, a shape, and a card kind implementing
// it with two views, its front beside the navigation and its poster taking the whole page.

import { defineInterface, defineThing, str } from "@earendil-works/p4/v1";

/** A message of the fixtures (the chrome renders the views' titles). */
export const label = (key: string) => ({ namespace: "chrome-kinds", key, params: [] });

/** A shape: a size, for everyone to use. */
export const ShapeV1 = defineInterface("chrome-kinds.shape", {
	version: 1,
	state: { size: str() },
	ticks: { use: { label: label("use"), for: "people" } },
	defaultTicks: { everyone: ["use"] },
});

/** A card: a shape with two views of its own. */
export const CardKind = defineThing("chrome-kinds.card", {
	implements: ShapeV1,
	version: 1,
	makers: "anyone",
	views: ["chrome-kinds.front", "chrome-kinds.poster"],
	ticks: {},
});
