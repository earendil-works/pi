// The base probe's contracts: `Counter`, an object per `id` whose state counts the objects the server made so far
// (`useHeld`'s browser test reads whether a remount held anew), and the component token its page places.

import { int, Server, str } from "@earendil-works/pi-roam/v1";
import { baseProbePlugin } from "./plugin.ts";

/** An object per `id`; `made` is how many objects of it the server made so far. */
export const Counter = baseProbePlugin.remote("counter", {
	version: 1,
	params: { id: str() },
	hostAddress: () => Server(),
	state: { made: int() },
});
