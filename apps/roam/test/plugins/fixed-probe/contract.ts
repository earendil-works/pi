// The fixed things' page fixtures (test code, `plugins/things/test/settings-view.test.ts`): a crew, a workspace made
// with a fixed badge whose page words its fixed things' line, a bare one made with a fixed badge whose page words
// none (the things layer's generic line), and helpers seeded in Pi that only agents are let in on.

import { obj } from "@earendil-works/pi-roam/v1";
import { fixedProbePlugin } from "./plugin.ts";

/** A message of the fixtures. */
export const label = (key: string) => ({ namespace: fixedProbePlugin.name, key, params: [] });

/** A badge, only a plugin makes it: Use, for everyone. */
export const BadgeKind = fixedProbePlugin.thing("badge", {
	version: 1,
	ticks: { use: { label: label("use"), atLeast: "viewer" } },
});

/** Helpers: seeded in Pi (fixed there), an agents' tick alone, so no person is let in on them. */
export const HelpersKind = fixedProbePlugin.thing("helpers", {
	version: 1,
	ticks: { assist: { label: label("assist"), for: "agents", atLeast: "viewer" } },
	seed: { name: "Helpers", input: {} },
});

/** A crew: holds workspaces, made with its fixed badge; its page words the line. */
export const Crew = fixedProbePlugin.workspace("crew", {
	make: { atLeast: "editor", for: "people" },
	leaf: false,
	input: obj({}),
});

/** A bare workspace made with its fixed badge; its page words no line. */
export const Bare = fixedProbePlugin.workspace("bare", {
	make: { atLeast: "editor", for: "people" },
	leaf: false,
	input: obj({}),
});
