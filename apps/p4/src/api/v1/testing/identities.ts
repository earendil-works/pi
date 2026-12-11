// Who a test is (`person`, `owner`, and `testServer`'s sign-ins): a test signs a client or a page in as a person who
// exists in the things store, made here as the owner would by hand (`manual`: no source's cleanup takes them), or as the
// machine's owner; both run as the server on the test's server, through the things layer's own store, so a plugin's
// test never imports it. The sign-ins: one more core facet of a test server only, which authenticates a request
// carrying a token `testServer` issued in the test's own process (`Authorization: Bearer <token>`), as the principal it
// was issued for: a person's with a sign-in id of its own per token, as the sign-in plugin issues them (the base records
// each link under it). p4's base has no sign-in of its own (a plugin brings one); this facet lets a plugin's end-to-end
// test reach the server as a page does without one. Never part of a Pi's own server: only `testServer` passes it.

import { defineFacet, type Facet } from "@earendil-works/chord";
import type { Context } from "@earendil-works/chord/context";
import { Authenticators, type HttpRequest } from "@earendil-works/chord/http";
import type { P4Principal, PluginName, Rung, SignInId, WorkspaceId } from "@earendil-works/p4/v1";
import { newToken } from "@earendil-works/p4/v1/server";
import { ThingsStore } from "../../../things/contract.server.ts";
import type { PagePerson } from "./open-page.ts";
import type { TestServer } from "./test-server.ts";

/** The machine's owner, as a link or a page signs in: `openPage({ as: owner, … })`. */

export function owner(server: Pick<TestServer, "host">, context: Context): Promise<PagePerson> {
	return server.host.root(async (ctx) => {
		const { person, name } = await (await ctx.get(ThingsStore, {})).machineOwner({}, ctx);
		return { kind: "person", person, name };
	}, context);
}

/** What a person made here, and their roles, are written as: by hand. */

const MANUAL = { kind: "manual" } as const;

/** Who sets a test person's roles, as Share's "Why?" names it: the test harness, a plugin. */

const TEST = { kind: "plugin", plugin: "pi.testing" as PluginName } as const;

/**
 * A new person named `name`, given `role` (Editor by default) in each workspace of `in` (none by default), as the owner
 * would by hand;
 * a workspace that doesn't exist rejects with the store's refusal (the person made stays).
 */

export function person(
	server: Pick<TestServer, "host">,
	args: { readonly name: string; readonly in?: readonly WorkspaceId[]; readonly role?: Rung },
	context: Context,
): Promise<PagePerson> {
	const { name, in: workspaces = [] } = args;
	return server.host.root(async (ctx) => {
		const store = await ctx.get(ThingsStore, {});
		const person = await store.createPerson({ name, madeBy: MANUAL }, ctx);
		for (const workspace of workspaces) {
			const party = { kind: "person", person } as const;
			await store.setRole({ workspace, party, role: args.role ?? "editor", source: MANUAL, by: TEST }, ctx);
		}
		return { kind: "person", person, name };
	}, context);
}

/** A test server's sign-ins: the facet it loads, how a test gets a token for a principal, and their end. */

export type TestSignIns = {
	readonly facet: Facet<P4Principal>;
	/** A new token that authenticates as `principal` for the server's life; none once it stopped. */
	issue(principal: P4Principal): string;
	/** The server stopped: every token ends, and its principal is let go. */
	close(): void;
};

/** New sign-ins for one test server: tokens live as long as it does. */

export function testSignIns(): TestSignIns {
	const issued = new Map<string, P4Principal>();
	let closed = false;
	const principalOf = (request: HttpRequest): P4Principal | undefined => {
		const header = request.headers.get("authorization");
		const token = header === null ? undefined : /^Bearer\s+(\S+)$/i.exec(header)?.[1];
		return token === undefined ? undefined : issued.get(token);
	};
	// A test's tokens are never revoked: a link stays until it or the server closes (the base records it).
	const facet = defineFacet<P4Principal>((_host, self) => self.contribute(Authenticators, principalOf));
	return {
		facet,
		issue: (principal) => {
			if (closed) throw new Error("testServer: the server stopped, it signs nobody in");
			const token = newToken();
			// The test authenticator's own sign-ins: their ids are made here, as `SignIns.issue` makes the real ones.
			const signIn = newToken(12) as SignInId;
			issued.set(token, principal.kind === "person" ? { ...principal, signIn } : principal);
			return token;
		},
		close: () => {
			closed = true;
			issued.clear();
		},
	};
}
