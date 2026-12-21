// The owner's sign-in (the `owner` provider): a one-time owner link, made by the command `owner-link`.
// Single use, 10 minutes; a fresh one drops the previous. Any process of the owner's OS user may ask for one over the
// data directory's socket: a stated non-goal. The owner is read from the things store when the link is used. A valid
// link always signs in, whoever the browser is; a refused one answers the name the browser is still signed in as
// (`linkRefused`), so its page offers Pi instead of a fresh link.

import {
	contribute,
	type EpochMs,
	epochNow,
	epochPlus,
	type FacetHost,
	type PiRoamPrincipal,
} from "@earendil-works/pi-roam/v1";
import {
	hashToken,
	matchesHash,
	newToken,
	People,
	ServerCommands,
	ServerRuntime,
} from "@earendil-works/pi-roam/v1/server";
import { asRequested, underOldPrefix } from "./base-routes.ts";
import { browserLabel } from "./browser-label.ts";
import { SIGN_IN_PREFIX, SignInFlow, SignInProviders } from "./contract.server.ts";
import { linkAnswer, linkPage, linkRefused, linkStylesheet, signedInPerson } from "./link-page.ts";
import { messages } from "./messages.ts";
import { signInPlugin } from "./plugin.ts";

/** How long an owner link is valid: 10 minutes. */
const OWNER_LINK_MS = 10 * 60_000;

/** The owner provider's name, and so its routes' prefix. */
export const OWNER = "owner";

/** The owner link's page and post. */
export const OWNER_PATH = `${SIGN_IN_PREFIX}${OWNER}/`;

/** Serves the owner provider and the command `owner-link` on `host`. */
export function serveOwner(host: FacetHost<PiRoamPrincipal>): void {
	const ownerLink = new OwnerLink();
	contribute(host, signInPlugin.id("owner"), (self) => {
		const runtime = self.registry(ServerRuntime);
		self.contribute(SignInProviders, {
			name: OWNER,
			title: messages.message("owner"),
			routes: {
				"GET /": async (request) => ({
					kind: "html",
					body: linkPage(asRequested(OWNER_PATH, request.path), request.nonce),
				}),
				"GET /link.css": linkStylesheet,
				"POST /": async (request, ctx) => {
					const body = (await request.json()) as { readonly token?: unknown } | null;
					// A trust boundary: anyone may post here.
					if (typeof body?.token !== "string") return linkRefused(undefined);
					if (!ownerLink.consume(body.token)) return linkRefused(await signedInPerson(ctx));
					// The machine's owner as the things store has them now.
					const owner = await (await ctx.get(People, {})).owner({}, ctx);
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
		// `pi-roam` asks it over the data directory's socket, which only the owner's processes reach.
		self.contribute(ServerCommands, {
			name: "owner-link",
			run: async () => {
				const listening = runtime.value.listening();
				if (listening === undefined) throw new Error("pi-roam: the server does not listen yet");
				return ownerLink.renew(`http://127.0.0.1:${listening.port}`);
			},
		});
	});
}

/** The owner link and its one-time token: made on request, consumed by its first use. */
class OwnerLink {
	#hash: string | undefined;
	#expiresAt: EpochMs | undefined;

	/**
	 * A fresh link at `origin` (the previous one invalid from then on), valid 10 minutes. Under the old prefix until
	 * step 2 of the rename: the desktop apps released before it take an owner link there only.
	 */
	renew(origin: string): string {
		const token = newToken();
		this.#hash = hashToken(token);
		this.#expiresAt = epochPlus(epochNow(), OWNER_LINK_MS);
		return `${origin}${underOldPrefix(OWNER_PATH)}#${token}`;
	}

	/** Whether `token` is the current one and has not expired; it is used up either way when it matches. */
	consume(token: string): boolean {
		const hash = this.#hash;
		if (hash === undefined || !matchesHash(token, hash)) return false;
		this.#hash = undefined;
		return this.#expiresAt !== undefined && epochNow() < this.#expiresAt;
	}
}
