// What the pages ask of what the server runs before they say that another plugin doesn't answer (`web/plugin-wait.ts`).
// The base declares and serves it (`plugin-rollout-server.ts`); no plugin uses it, `/v1` doesn't export it. Data only:
// the page bundle imports it.

import { bool, obj, remote } from "@earendil-works/chord";
import { Server } from "@earendil-works/pi-roam/v1";

/**
 * Whether the pages have what the server runs, or are about to, for every signed-in person: not `settled` while a change
 * of what runs is under way (the server takes new code before the pages get theirs), nor while Pi's own code changed on
 * disk, which keeps every new script from the pages until a restart. `current`: every plugin's code on disk is what
 * runs, or a plugin's version may be another than its manifest says (its new code did not start, or waits for an apply).
 */
export const PluginRollout = remote("pi.plugin-rollout", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: { settled: bool(), current: bool() },
});
