// The server command `pi-look-up` (`ServerCommands`), for the desktop apps: which Pi a deep link opens. The link names
// the Pi by its id at its relay and the route of its page (`<bundle id>://open/<pi id>/<route>`); the command asks
// the relays (`PiRelays`, which answers `notClaimed` for an id no relay knows or a route that is no page's), and the
// app opens the Pi the answer names at the route it asked with.

import {
	type Context,
	checkValue,
	contribute,
	type FacetHost,
	invalid,
	type JsonValue,
	obj,
	type PiRoamPrincipal,
	type Static,
	str,
} from "@earendil-works/pi-roam/v1";
import { PiRelays, ServerCommands } from "@earendil-works/pi-roam/v1/server";
import { hostBridgePlugin } from "./plugin.ts";

/**
 * The command's arguments: the Pi's id at its relay (letters, digits, `.`, `_`, `-`) and the route of its page (a path
 * from `/`, no second `/` after it, with its query and fragment).
 */
const LookUpArgs = obj({
	pi: str({ pattern: "^[A-Za-z0-9._-]{1,128}$" }),
	route: str({ max: 8192, pattern: "^/(?!/)\\S*$" }),
});

/** Contributes the command `pi-look-up` on `host`. */
export function servePiLookUp(host: FacetHost<PiRoamPrincipal>): void {
	contribute(host, hostBridgePlugin.id("pi-look-up"), (self) => {
		const relays = self.registry(PiRelays);
		self.contribute(ServerCommands, {
			name: "pi-look-up",
			run: async (context: Context, args?: JsonValue) => {
				const { pi, route } = argsOf(args);
				return relays.value.lookUp(pi, route, context);
			},
		});
	});
}

/** `args` as `LookUpArgs` says, refused otherwise (a trust boundary: the socket's arguments). */
function argsOf(args: JsonValue | undefined): Static<typeof LookUpArgs> {
	const wrong = checkValue(LookUpArgs, args);
	if (wrong !== undefined) throw invalid("args", `pi-look-up: ${wrong}`);
	// Checked against `LookUpArgs` just now.
	return args as Static<typeof LookUpArgs>;
}
