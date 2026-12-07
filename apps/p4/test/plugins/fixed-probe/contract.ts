// The fixed things' page fixtures (test code, `plugins/things/test/settings-view.test.ts`): a crew, a workspace made
// with a fixed badge whose page words its fixed things' line, and a bare one made with a fixed badge whose page words
// none (the things layer's generic line).

import { obj } from "@earendil-works/p4/v1";
import { fixedProbePlugin } from "./plugin.ts";

/** A message of the fixtures. */
export const label = (key: string) => ({ namespace: fixedProbePlugin.name, key, params: [] });

/** A badge, only a plugin makes it: Use, for everyone. */
export const BadgeKind = fixedProbePlugin.thing("badge", {
	version: 1,
	makers: "plugin",
	ticks: { use: { label: label("use") } },
	defaultTicks: { everyone: ["use"] },
});

/** A crew: holds workspaces, made with its fixed badge; its page words the line. */
export const Crew = fixedProbePlugin.workspace("crew", { leaf: false, makers: "people", input: obj({}) });

/** A bare workspace made with its fixed badge; its page words no line. */
export const Bare = fixedProbePlugin.workspace("bare", { leaf: false, makers: "people", input: obj({}) });
