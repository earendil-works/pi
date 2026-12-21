// A test relay (as the Radius plugin's): a forwarded request carrying `x-relay-probe: <SECRET>` is admitted as relayed
// from `ORIGIN`, framed by `SHELL`, so a case sees what a route answers inside a shell's frame.

import { contribute, defineFacet } from "@earendil-works/pi-roam/v1";
import { Http } from "@earendil-works/pi-roam/v1/server";
import { relayProbePlugin } from "./plugin.ts";

/** The header and value a relayed request carries. */
export const RELAY_HEADER = "x-relay-probe";
export const SECRET = "probe-secret";

/** The origin a relayed request is admitted as, and the shell allowed to frame its page. */
export const ORIGIN = "https://pi.relay.test";
export const SHELL = "https://shell.relay.test";

export default defineFacet((host) => {
	contribute(host, relayProbePlugin.id("relay"), (self) => {
		self.contribute(Http, {
			relays: [
				{
					name: relayProbePlugin.id("relay"),
					verify: (request) =>
						request.headers.get(RELAY_HEADER) === SECRET ? { origin: ORIGIN, framer: SHELL } : undefined,
				},
			],
		});
	});
});
