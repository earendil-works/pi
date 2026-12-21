// Who stands behind a request the host link relayed, for the sign-in plugin (`RelayedIdentities`): the principal the
// link marked (`remote-mark.ts`) as an identity. The registered owner signs in as the machine's owner; a Radius user
// as the person with their roster identity (`("radius", <user id>)`, or `radius:<gateway>` for another gateway); an
// admission as the person with its identity (`pi.radius.admission`), which lasts as long as its sign-ins; a joiner may
// only redeem an invite, for the admission identity the relay made for that request; a Radius user joining (a join
// grant) only for their roster identity, answered once Radius took the access report naming them. The sign-in
// plugin serves the route Radius's shell opens (`/_pi-roam/sign-in/radius/`, the shell still asks at the old prefix,
// `/_p4/sign-in/radius/`, until step 2 of the rename) and holds sign-ins to these identities.

import type { Ctx } from "@earendil-works/pi-roam/v1";
import type { RelayedIdentity, RelayedIdentitySource, SignInProvider } from "@earendil-works/pi-roam/v1/server/sign-in";
import { DEFAULT_GATEWAY } from "./gateway.ts";
import { messages } from "./messages.ts";
import { RADIUS_SIGN_IN_PROVIDER, radiusPlugin } from "./plugin.ts";
import { type MarkedPrincipal, principalOf, RELAY } from "./remote-mark.ts";

/** The title of new owner sign-ins. Their identity is separate from the roster and has no route of its own. */
export const RemoteOwnerSignIn = {
	name: radiusPlugin.id("remote-owner"),
	title: messages.message("remoteSignIn"),
	routes: {},
} satisfies SignInProvider;

/** The title of the sign-ins of Radius users (and of owner sign-ins made before `RemoteOwnerSignIn`). */
export const RadiusSignIn = {
	name: RADIUS_SIGN_IN_PROVIDER,
	title: messages.message("remoteSignIn"),
	routes: {},
} satisfies SignInProvider;

/** The provider of admission identities: one per admission, the person who came by link without an account. */
export const ADMISSION_PROVIDER = radiusPlugin.id("admission");

/** Where a page signed out through Radius goes: Radius clears its cookie there and opens its shell. */
const LEAVE = "/__leave";

/**
 * The provider of Radius users' identities at `gateway`: `radius` for the default one; another deployment does not
 * vouch for the same user IDs.
 */
export function rosterProvider(gateway: string): string {
	return gateway === DEFAULT_GATEWAY ? RADIUS_SIGN_IN_PROVIDER : `${RADIUS_SIGN_IN_PROVIDER}:${gateway}`;
}

/**
 * The relayed identities of the host link, for the Pi registered as `registration` now (`undefined`: none). A link
 * redeemed for an anonymous joiner records its admission in `admitted`, which the link's answer to that channel takes
 * (`x-radius-admit`); one redeemed for a Radius user joining is answered once `reported` says Radius took a report
 * naming them: the page then opens the Pi, where Radius's sign-in finds them among its users.
 */
export function remoteIdentities(
	registration: () => { readonly gateway: string; readonly principal: string } | undefined,
	admitted: Admitted,
	reported: (user: string, ctx: Ctx) => Promise<void>,
): RelayedIdentitySource {
	return {
		relay: RELAY,
		route: RADIUS_SIGN_IN_PROVIDER,
		leave: LEAVE,
		joined: async ({ provider, subject }, ctx) => {
			if (provider === ADMISSION_PROVIDER) admitted.record(subject);
			else await reported(subject, ctx);
		},
		identityOf: (request) => {
			const principal = principalOf(request);
			const registered = registration();
			if (principal === undefined || registered === undefined) return undefined;
			return identityOf(principal, registered);
		},
	};
}

/** How long a recorded admission waits for the answer to its channel to take it. */
const ADMITTED_MS = 60_000;

/**
 * The admissions p4 just signed in, each until the link's answer to its channel takes it (`take`), at most
 * `ADMITTED_MS` (a channel that closed before its answer never takes one).
 */
export class Admitted {
	/** Each admission's time recorded, in the order recorded: the oldest first. */
	readonly #at = new Map<string, number>();

	/** Records admission `admission`, signed in now. */
	record(admission: string): void {
		const now = Date.now();
		for (const [old, at] of this.#at) {
			if (now - at < ADMITTED_MS) break;
			this.#at.delete(old);
		}
		this.#at.set(admission, now);
	}

	/** Whether admission `admission` was recorded (and not expired), taking it out. */
	take(admission: string): boolean {
		const at = this.#at.get(admission);
		this.#at.delete(admission);
		return at !== undefined && Date.now() - at < ADMITTED_MS;
	}
}

/** The identity of marked principal `principal` on the Pi registered as `registered`. */
function identityOf(
	principal: MarkedPrincipal,
	registered: { readonly gateway: string; readonly principal: string },
): RelayedIdentity {
	switch (principal.kind) {
		case "owner":
			return { kind: "owner", provider: RemoteOwnerSignIn.name, subject: registered.principal };
		case "user":
			return { kind: "identity", provider: rosterProvider(registered.gateway), subject: principal.user };
		case "admission":
			return { kind: "admission", provider: ADMISSION_PROVIDER, subject: principal.admission };
		case "joining":
			return { kind: "joining", provider: ADMISSION_PROVIDER, subject: principal.admission };
		case "joiningUser":
			return { kind: "joining", provider: rosterProvider(registered.gateway), subject: principal.user };
	}
}
