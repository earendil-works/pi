// A test relay with identities (as the Radius plugin's host link): a forwarded request carrying
// `x-relayed-probe: <SECRET>` is admitted as relayed from `ORIGIN`, and stands for the identity its
// `x-relayed-probe-identity` (`owner`, `identity`, `admission`, `joining`, `joiner`) and `x-relayed-probe-subject` name
// (`RelayedIdentities`): `admission` and `joiner` (an anonymous joiner) are of `ADMISSION_PROVIDER`, `identity` and
// `joining` (a user joining) of `PROVIDER`.
// Its sign-in route is `/_pi-roam/sign-in/probe/`; a page signed out through it leaves to `LEAVE`. The joining
// identities it was told were redeemed for (`joined`) are listed at `JOINED_PATH`, in order.
// roam-test: keeps state (who joined; `src/api/v1/testing/kept-servers.ts`)

import { contribute, defineFacet } from "@earendil-works/pi-roam/v1";
import { Http } from "@earendil-works/pi-roam/v1/server";
import { RelayedIdentities, type RelayedIdentity } from "@earendil-works/pi-roam/v1/server/sign-in";
import { relayedProbePlugin } from "./plugin.ts";

/** The header and value a relayed request carries. */
export const RELAY_HEADER = "x-relayed-probe";
export const SECRET = "relayed-probe-secret";

/** The headers naming the identity behind a relayed request. */
export const IDENTITY_HEADER = "x-relayed-probe-identity";
export const SUBJECT_HEADER = "x-relayed-probe-subject";

/** The origin a relayed request is admitted as. */
export const ORIGIN = "https://pi.relayed.test";

/** The relay's name, its sign-in route's, and where a page signed out leaves to. */
export const RELAY = relayedProbePlugin.id("relay");
export const ROUTE = "probe";
export const LEAVE = "/__probe-leave";

/** The provider of the owner's identity, of users', and of admissions' (those who joined by link without one). */
export const OWNER_PROVIDER = relayedProbePlugin.id("owner");
export const PROVIDER = relayedProbePlugin.id("user");
export const ADMISSION_PROVIDER = relayedProbePlugin.id("admission");

/** Where the joining identities the relay was told of are listed (public: a test's own route). */
export const JOINED_PATH = "/_relayed-probe/joined";

export default defineFacet((host) => {
	contribute(host, RELAY, (self) => {
		const joined: RelayedIdentity[] = [];
		self.contribute(Http, {
			routes: {
				[`GET ${JOINED_PATH}`]: { public: true, handler: async () => ({ kind: "json", value: joined }) },
			},
			relays: [
				{
					name: RELAY,
					verify: (request) => (request.headers.get(RELAY_HEADER) === SECRET ? { origin: ORIGIN } : undefined),
				},
			],
		});
		self.contribute(RelayedIdentities, {
			relay: RELAY,
			route: ROUTE,
			leave: LEAVE,
			joined: async (identity) => {
				joined.push(identity);
			},
			identityOf: (request): RelayedIdentity | undefined => {
				const subject = request.headers.get(SUBJECT_HEADER);
				if (subject === null) return undefined;
				switch (request.headers.get(IDENTITY_HEADER)) {
					case "owner":
						return { kind: "owner", provider: OWNER_PROVIDER, subject };
					case "identity":
						return { kind: "identity", provider: PROVIDER, subject };
					case "admission":
						return { kind: "admission", provider: ADMISSION_PROVIDER, subject };
					case "joining":
						return { kind: "joining", provider: PROVIDER, subject };
					case "joiner":
						return { kind: "joining", provider: ADMISSION_PROVIDER, subject };
					default:
						return undefined;
				}
			},
		});
	});
});
