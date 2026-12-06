// The chrome's thing fixtures (test code, `plugins/chrome/test/`, the page host's
// `plugins/things/test/page-view.test.ts`): an interface, a shape, and a card kind implementing it with two views, its
// front beside the navigation and its poster taking the whole page; and a tag kind with no view and no interface, which
// opens in its Settings face.

import { str } from "@earendil-works/p4/v1";
import { chromeKindsPlugin } from "./plugin.ts";

/** A message of the fixtures (the chrome renders the views' titles). */
export const label = (key: string) => ({ namespace: chromeKindsPlugin.name, key, params: [] });

/** A shape: a size, for everyone to use. */
export const ShapeV1 = chromeKindsPlugin.interface("shape", {
	version: 1,
	state: { size: str() },
	ticks: { use: { label: label("use"), for: "people" } },
	defaultTicks: { everyone: ["use"] },
});

/** A card: a shape with two views of its own. */
export const CardKind = chromeKindsPlugin.thing("card", {
	implements: ShapeV1,
	version: 1,
	makers: "anyone",
	views: [chromeKindsPlugin.view("front"), chromeKindsPlugin.view("poster")],
	ticks: {},
});

/**
 * A tag: a kind with no view of its own and no interface, so it opens in its Settings face; everyone is given Use, so a
 * person is let in and What is here opens it (a bare row would offer only Share).
 */
export const TagKind = chromeKindsPlugin.thing("tag", {
	version: 1,
	makers: "anyone",
	ticks: { use: { label: label("use"), for: "people" } },
	defaultTicks: { everyone: ["use"] },
});
