// The owner's sign-in (the `owner` provider): a one-time owner link (single use, 10 minutes; a fresh one drops the
// previous), made for `p4` by the command `owner-link` over the data directory's socket (any process of the owner's OS
// user may ask it: a stated non-goal). Its page posts the fragment's token; the route signs in the machine's
// owner (read from the things store when the link is used) through `SignInFlow`, the identity (`owner`, the owner's
// person) mapped to that person. A link that is not valid (used up, expired, never made) refuses, except for a browser
// signed in as the owner already (its bearer token): it opens Pi and keeps its sign-in, so the owner who opens the link
// again finds Pi, not a refusal. A valid link is used up whoever posts it, as at a first use.

import {
	type Ctx,
	contribute,
	type EpochMs,
	epochNow,
	epochPlus,
	type FacetHost,
	type P4Principal,
} from "@earendil-works/p4/v1";
import { hashToken, matchesHash, newToken, ServerCommands, ServerRuntime } from "@earendil-works/p4/v1/server";
import { ThingsStore } from "../things/contract.server.ts";
import { browserLabel } from "./browser-label.ts";
import { SIGN_IN_PREFIX, SignInFlow, SignInProviders } from "./contract.server.ts";
import { linkAnswer, linkPage, linkStylesheet } from "./link-page.ts";
import { messages } from "./messages.ts";
import { signInPlugin } from "./plugin.ts";

/** How long an owner link is valid: 10 minutes. */
const OWNER_LINK_MS = 10 * 60_000;

/** The owner provider's name, and so its routes' prefix. */
export const OWNER = "owner";

/** The owner link's page and post. */
export const OWNER_PATH = `${SIGN_IN_PREFIX}${OWNER}/`;

/** Serves the owner provider and the command `owner-link` on `host`. */
export function serveOwner(host: FacetHost<P4Principal>): void {
	const ownerLink = new OwnerLink();
	contribute(host, signInPlugin.id("owner"), (self) => {
		const runtime = self.registry(ServerRuntime);
		self.contribute(SignInProviders, {
			name: OWNER,
			title: messages.message("owner"),
			routes: {
				"GET /": async (request) => ({ kind: "html", body: linkPage(OWNER_PATH, request.nonce) }),
				"GET /link.css": linkStylesheet,
				"POST /": async (request, ctx) => {
					const body = (await request.json()) as { readonly token?: unknown } | null;
					// A trust boundary: anyone may post here.
					if (typeof body?.token !== "string") return { kind: "error", status: 403 };
					if (!ownerLink.consume(body.token)) {
						return (await signedInAsOwner(ctx)) ? linkAnswer("/") : { kind: "error", status: 403 };
					}
					// The machine's owner as the things store has them now.
					const owner = await (await ctx.get(ThingsStore, {})).machineOwner({}, ctx);
					const flow = await ctx.get(SignInFlow, {});
					await flow.identify({ provider: OWNER, subject: owner.person, person: owner.person }, ctx);
					const done = await flow.complete(
						{
							provider: OWNER,
							subject: owner.person,
							name: owner.name,
							makes: "none",
							label: browserLabel(request.headers.get("user-agent")),
							kind: "browser",
						},
						ctx,
					);
					return done.kind === "signed-in" ? linkAnswer("/", done.issued.token) : { kind: "error", status: 403 };
				},
			},
		});
		// `p4` asks it over the data directory's socket, which only the owner's processes reach.
		self.contribute(ServerCommands, {
			name: "owner-link",
			run: async () => {
				const listening = runtime.value.listening();
				if (listening === undefined) throw new Error("p4: the server does not listen yet");
				return ownerLink.renew(`http://127.0.0.1:${listening.port}`);
			},
		});
	});
}

/**
 * Whether the request is signed in as the machine's owner (its sign-in checked by the authenticator, which ran before
 * the route): such a browser gets nothing from an owner link it does not have already. The owner is read only for a
 * person's request.
 */
async function signedInAsOwner(ctx: Ctx): Promise<boolean> {
	// The server authenticated it: a p4 principal (Chord types an HTTP route's principal as any app's).
	const me = ctx.principal as P4Principal | undefined;
	if (me?.kind !== "person") return false;
	return me.person === (await (await ctx.get(ThingsStore, {})).machineOwner({}, ctx)).person;
}

/** The owner link and its one-time token: made on request, consumed by its first use. */
class OwnerLink {
	#hash: string | undefined;
	#expiresAt: EpochMs | undefined;

	/** A fresh link at `origin` (the previous one no longer valid), valid 10 minutes. */
	renew(origin: string): string {
		const token = newToken();
		this.#hash = hashToken(token);
		this.#expiresAt = epochPlus(epochNow(), OWNER_LINK_MS);
		return `${origin}${OWNER_PATH}#${token}`;
	}

	/** Whether `token` is the current one and has not expired; it is used up either way when it matches. */
	consume(token: string): boolean {
		const hash = this.#hash;
		if (hash === undefined || !matchesHash(token, hash)) return false;
		this.#hash = undefined;
		return this.#expiresAt !== undefined && epochNow() < this.#expiresAt;
	}
}
