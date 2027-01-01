// Signing in another device (the `link` provider): a person makes a one-time link for themself on their own page
// (`MySignIns.linkDevice`) and opens it on the other device, which it signs in as them. One link per person: a newer
// one replaces their previous unused one. It lasts 10 minutes and is used once, kept only as its secret's hash, by
// person (`DeviceLinksTable`). The token is `<person>.<secret>`, in the link's fragment, which the link's page posts
// (`linkPage`, as the owner link's); on an iPhone the page that puts Pi on its home screen comes after it. The link opens at the Pi's own address, never a relay's: through a relay a sign-in
// counts only as the identity the relay names (`sign-ins.ts`, Rule 2), which a link's is not.

import {
	arr,
	type Ctx,
	contribute,
	EpochMs,
	epochNow,
	epochPlus,
	type FacetHost,
	HOME_SCREEN_PATH,
	inArray,
	invalid,
	isLoopback,
	method,
	nul,
	obj,
	PersonId,
	type PiRoamPrincipal,
	str,
	union,
} from "@earendil-works/pi-roam/v1";
import { hashToken, matchesHash, newToken, People, PersonsRemoved } from "@earendil-works/pi-roam/v1/server";
import { asRequested } from "./base-routes.ts";
import { browserLabel } from "./browser-label.ts";
import { SIGN_IN_PREFIX, SignInFlow, SignInProviders } from "./contract.server.ts";
import { linkAnswer, linkPage, linkRefused, linkStylesheet, signedInPerson } from "./link-page.ts";
import { messages } from "./messages.ts";
import { signInPlugin } from "./plugin.ts";

/** How long a device link is valid: 10 minutes, as an owner link. */
export const DEVICE_LINK_MS = 10 * 60_000;

/** The device links' provider name, and so its routes' prefix. */
export const LINK = "link";

/** The device link's page and post. */
export const LINK_PATH = `${SIGN_IN_PREFIX}${LINK}/`;

/** One row per person with an unused device link: its secret's hash and when it expires. */
export const DeviceLinksTable = signInPlugin.table("device-links", {
	version: 1,
	columns: { person: PersonId, hash: str(), expiresAt: EpochMs },
	key: ["person"],
});

/**
 * The device links (server only; it checks no caller): `mint`, a new link's token for person `person` (their previous
 * one invalid from then on) and when it expires; `redeem`, the person a token signs in, used up by its first match,
 * `null` for a token that is unknown, used, replaced or expired; `forget`, the links of persons removed from the Pi.
 */
export const DeviceLinks = signInPlugin.local("device-links", {
	version: 1,
	params: {},
	members: {
		mint: method(obj({ person: PersonId }), obj({ token: str(), expiresAt: EpochMs })),
		redeem: method(str(), union([PersonId, nul()])),
		forget: method(obj({ persons: arr(PersonId) })),
	},
});

/** Serves `DeviceLinks`, the `link` provider and its step for removed persons (`PersonsRemoved`) on `host`. */
export function serveDeviceLinks(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(DeviceLinks, (_params, self) => {
		const links = self.table(DeviceLinksTable);
		return {
			mint: ({ person }, ctx) =>
				self.tx(async (tx) => {
					// 128 bits: plenty for a link used once within minutes, and a shorter link makes a QR code easier to scan.
					const secret = newToken(16);
					const expiresAt = epochPlus(epochNow(), DEVICE_LINK_MS);
					tx.put(links, { person, hash: hashToken(secret), expiresAt });
					return { token: `${person}.${secret}`, expiresAt };
				}, ctx),
			redeem: (token, ctx) => {
				const parsed = tokenParts(token);
				if (parsed === undefined) return Promise.resolve(null);
				const { person, secret } = parsed;
				// Read and used up in one transaction: two posts of one link sign in once.
				return self.tx(async (tx) => {
					const row = await tx.get(links, { person });
					if (row === undefined || !matchesHash(secret, row.hash)) return null;
					tx.delete(links, { person });
					return epochNow() < row.expiresAt ? person : null;
				}, ctx);
			},
			forget: ({ persons }, ctx) =>
				self.tx(async (tx) => {
					tx.deleteWhere(links, (r) => inArray(r.person, persons));
					return null;
				}, ctx),
		};
	});
	// A host-lifetime object: the step is there for every removal, whether a link was made since the start or not.
	contribute(host, signInPlugin.id("link"), (self) => {
		const links = self.get(DeviceLinks, {});
		self.contribute(PersonsRemoved, async (persons, context) => {
			await links.forget({ persons: [...persons] }, context);
		});
		self.contribute(SignInProviders, {
			name: LINK,
			title: messages.message("link"),
			routes: {
				"GET /": async (request) => ({
					kind: "html",
					body: linkPage(asRequested(LINK_PATH, request.path), request.nonce),
				}),
				"GET /link.css": linkStylesheet,
				"POST /": async (request, ctx) => {
					const body = (await request.json()) as { readonly token?: unknown } | null;
					// A trust boundary: anyone may post here.
					if (typeof body?.token !== "string") return linkRefused(undefined);
					const person = await (await ctx.get(DeviceLinks, {})).redeem(body.token, ctx);
					if (person === null) return linkRefused(await signedInPerson(ctx));
					return signIn(person, request.headers.get("user-agent"), ctx);
				},
			},
		});
	});
}

/**
 * The link's origin for a page at `origin` on a Pi answering on host names `hosts` besides loopback (the `Http`
 * router's): the page's own when it is one of them; else the Pi's host name's (`hosted`, `PublicAddresses`' `host`
 * address: the public address's first, as https), so a link made on the machine opens elsewhere; else, with none, the
 * page's own on loopback. Never a relay's address: through a relay a sign-in counts only as the identity the relay
 * names. A page at any other origin came through a relay, and with no host name the Pi has no address a link could
 * open: refused, with the words why.
 */
export function deviceLinkOrigin(origin: string, hosts: ReadonlySet<string>, hosted: string | undefined): string {
	// A trust boundary: the page names its origin.
	const page = URL.canParse(origin) ? new URL(origin) : undefined;
	if (page === undefined || (page.protocol !== "http:" && page.protocol !== "https:"))
		throw invalid("args", `sign-in: ${JSON.stringify(origin)} is no page's origin`);
	if (hosts.has(page.host)) return page.origin;
	if (hosted !== undefined) return hosted;
	if (isLoopback(page)) return page.origin;
	throw invalid("args", "sign-in: this Pi has no address of its own for a device link (only a relay's)", {
		message: messages.message("linkNoAddress"),
	});
}

/** A device link at `origin` carrying `token`. */
export function deviceLinkUrl(origin: string, token: string): string {
	return `${origin}${LINK_PATH}#${token}`;
}

/** Signs person `person` in on the browser asking (its `User-Agent` `userAgent`), as the identity the link is theirs. */
async function signIn(person: PersonId, userAgent: string | null, ctx: Ctx) {
	// A removal took the person since the link was made (their link went with them, unless this post read it first):
	// no one to sign in.
	const named = await (await ctx.get(People, {})).named({ person }, ctx);
	if (named === null) return linkRefused(await signedInPerson(ctx));
	const flow = await ctx.get(SignInFlow, {});
	await flow.identify({ provider: LINK, subject: person, person }, ctx);
	const done = await flow.complete(
		{
			provider: LINK,
			subject: person,
			name: named.name,
			makes: "none",
			label: browserLabel(userAgent),
			kind: "browser",
		},
		ctx,
	);
	if (done.kind !== "signed-in") return linkRefused(await signedInPerson(ctx));
	// A phone just signed in: how Pi gets onto its home screen comes next, as an icon made without that page's help opens
	// signed out. Only an iPhone says so here: an iPad says it is a Mac.
	return linkAnswer(/\biPhone\b/.test(userAgent ?? "") ? HOME_SCREEN_PATH : "/", done.issued.token);
}

/** A token's person and secret (`<person>.<secret>`; a secret has no dot), `undefined` for a text that is no token. */
function tokenParts(token: string): { readonly person: PersonId; readonly secret: string } | undefined {
	const dot = token.lastIndexOf(".");
	if (dot <= 0 || dot === token.length - 1) return undefined;
	// The person `mint` wrote before the dot; a forged one finds no row or no matching hash.
	return { person: token.slice(0, dot) as PersonId, secret: token.slice(dot + 1) };
}
