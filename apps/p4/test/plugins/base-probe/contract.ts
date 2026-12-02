// The base probe's contracts: `Counter`, an object per `id` whose state counts the objects the server made so far
// (`useHeld`'s browser test reads whether a remount held anew), and the component token its page places.

import { int, remote, Server, str } from "@earendil-works/p4/v1";

/** An object per `id`; `made` is how many objects of it the server made so far. */
export const Counter = remote("base-probe.counter", {
	version: 1,
	params: { id: str() },
	hostAddress: () => Server(),
	state: { made: int() },
});
