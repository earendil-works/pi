// The sign-ins of a test's server (`testServer`): one more core facet of that server only, which authenticates a
// request carrying a token `testServer` issued in the test's own process (`Authorization: Bearer <token>`), as the
// principal it was issued for: a person's with a sign-in id of its own per token, as the sign-in plugin issues them
// (the base records each link under it). p4's base has no sign-in of its own (a plugin brings one,
// ERNDL-1272); this facet lets a plugin's end-to-end test reach the server as a page does without one. Never part of a
// Pi's own server: only `testServer` passes it.

import { defineFacet, type Facet } from "@earendil-works/chord";
import { Authenticators, type HttpRequest } from "@earendil-works/chord/http";
import type { P4Principal } from "../../app.ts";
import type { SignInId } from "./ids.ts";
import { newToken } from "./server.ts";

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
