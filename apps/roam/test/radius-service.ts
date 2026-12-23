// The Radius a component test file's servers have for their gateway (`// roam-test: server test/radius-service.ts`): a
// stand-in of its sign-in side (`radius-stand-in.ts`), one for the process while a server of it is up. A case signs its
// Pi in through its `.node.ts` (`radius-case.node.ts`).

import type { ComponentServer } from "./component-server.ts";
import { type StandInRadius, startOAuthRadius } from "./radius-stand-in.ts";

/** The process's stand-in, and how many servers have it for their gateway. */
let up: { readonly radius: Promise<StandInRadius>; servers: number } | undefined;

export async function server(): Promise<ComponentServer> {
	up ??= { radius: startOAuthRadius(), servers: 0 };
	const mine = up;
	mine.servers += 1;
	const { gateway, close } = await mine.radius;
	return {
		env: { PI_ROAM_RADIUS_GATEWAY: gateway },
		// It keeps the tokens it granted and nothing of a case; the Pi's sign-in is the server's own to take back.
		reset: () => {},
		close: async () => {
			mine.servers -= 1;
			if (mine.servers > 0) return;
			up = undefined;
			await close();
		},
	};
}
