// What a component test file's servers start with where they need Radius (`// roam-test: server test/radius-service.ts`): a
// stand-in of its sign-in side on this machine (`radius-stand-in.ts`), the gateway each server names. A case signs its Pi
// in with `signInToRadius` (`radius-service.node.ts`), or as a person does, on the page.

import type { ComponentServer } from "./component-server.ts";
import { type StandInRadius, startOAuthRadius } from "./radius-stand-in.ts";

/** The stand-in Radius of the server running now. */
export let radius: StandInRadius;

export async function server(): Promise<ComponentServer> {
	radius = await startOAuthRadius();
	return {
		env: { PI_ROAM_RADIUS_GATEWAY: radius.gateway },
		// What it granted a case is that case's: the server's own sign-in is taken back, or the server goes.
		reset: () => {},
		close: () => radius.close(),
	};
}
