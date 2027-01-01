// The sign-in plugin's tests' host: the things plugin's world with Chord's HTTP component (`fetch`), the base's server
// facets (its core, the translations and the signed-in route) over a runtime that records `closeLinks` and `nameLinks` and says where it
// listens, and the sign-in plugin. `request` builds a Web request with a sign-in token carried as a bearer token, as a link's
// subprotocol, or none.
import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	type Context,
	type PersonId,
	type PiRoamPrincipal,
	type PluginFacet,
	type SignInId,
	translationsFacet,
} from "@earendil-works/pi-roam/v1";
import type { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { standInConfig } from "@earendil-works/pi-roam/v1/testing";
import { SIGNED_IN, serverCoreFacet } from "../../../test/base.ts";
import { type World, world } from "../../../test/things/world.ts";
import signInServer from "../server.ts";

/** The sign-in plugin as a host loads it. */
export const SIGN_IN: PluginFacet<PiRoamPrincipal> = { name: "pi.sign-in", facet: signInServer };

/**
 * A world with the sign-in plugin: the sign-ins whose links the base was asked to close, and the names it was asked to
 * give the open links of a person, each in order.
 */
export type SignInWorld = World & { readonly closed: SignInId[]; readonly named: LinksNamed[] };

/** A name the base was asked to give the open links of `person`. */
type LinksNamed = readonly [person: PersonId, name: string];

/**
 * A host with the things plugin, Chord's HTTP component, the base's server facet and the sign-in plugin, on its own
 * store or the one at `at` (a store an older version wrote, which the caller removes).
 */
export async function signInWorld(
	context: Context,
	more: readonly PluginFacet<PiRoamPrincipal>[] = [],
	{ listening = true, at }: { readonly listening?: boolean; readonly at?: string } = {},
): Promise<SignInWorld> {
	const closed: SignInId[] = [];
	const named: LinksNamed[] = [];
	const base = serverCoreFacet(runtime(closed, listening, named));
	const w = await world(
		context,
		[
			{ name: "pi.server", facet: base },
			{ name: "chord.translations", facet: translationsFacet<PiRoamPrincipal>() },
			{ name: "pi.signed-in", facet: SIGNED_IN },
			SIGN_IN,
			...more,
		],
		at === undefined ? {} : { at },
	);
	return Object.assign(w, { closed, named });
}

/**
 * The base's runtime as far as the things and sign-in plugins read it: listening on 4242 (or not yet), a data directory
 * with no carry-over file, no config files, the sign-ins whose links it was asked to close pushed to `closed`, the
 * names it was asked to give links to `named`.
 */
export function runtime(closed: SignInId[], listening = true, named: LinksNamed[] = []): ServerRuntime {
	return {
		machine: { user: "ann", hostname: "test" },
		config: standInConfig(),
		// A folder that is never made: no restore's carry-over file in it.
		dataDir: join(tmpdir(), `pi-roam-sign-in-test-${randomUUID()}`),
		listening: () => (listening ? { host: "127.0.0.1", port: 4242 } : undefined),
		closeLinks: (signIn: SignInId) => void closed.push(signIn),
		nameLinks: (names: ReadonlyMap<PersonId, string>) => void named.push(...names),
	} as unknown as ServerRuntime;
}

/** A request to `path` (`http://127.0.0.1`) carrying `token` as `carried`. */
export function request(
	path: string,
	{
		method = "GET",
		token,
		carried = "bearer",
		body,
	}: { method?: string; token?: string; carried?: "bearer" | "subprotocol"; body?: unknown } = {},
): Request {
	// A listener knows a request's `Host`; a Web request built here names it itself.
	const headers = new Headers({ host: "127.0.0.1" });
	if (token !== undefined && carried === "bearer") headers.set("authorization", `Bearer ${token}`);
	if (token !== undefined && carried === "subprotocol")
		headers.set("sec-websocket-protocol", `pi-roam, pi.token.${token}`);
	if (body !== undefined) headers.set("content-type", "application/json");
	return new Request(`http://127.0.0.1${path}`, {
		method,
		headers,
		...(body === undefined ? {} : { body: JSON.stringify(body) }),
	});
}
