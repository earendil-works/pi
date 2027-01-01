// Pi on an iPhone's home screen (the `home-screen` provider). iOS gives each icon storage of its own, so Pi opened from
// one is signed in as nobody, and a sign-in link opens in Safari. So the icon's address carries a start: a one-time
// secret that signs the icon in as its person, a sign-in of its own in their list.
//
// - The page with the steps (`GET /`, `home-screen-page.ts`) runs in the browser the person is signed in on. At their
//   press it asks for a start with that sign-in (`POST /start`) and puts a manifest together on the phone, the start in
//   its `start_url`: no server ever sends a manifest with a secret in it.
// - The icon opens that address at every start. The head of Pi's page takes the secret out of it (the base's
//   `home-screen-head.ts`) and, without a sign-in, goes on to `GET /open`, which posts it (`POST /open`), in an icon alone.
//
// A start is made by a person's own sign-in only, one that may sign in other devices (`mayLink`); it works once within a
// day, is kept as its hash alone, and is good only while the sign-in that made it lives: sign that one out, or End
// sign-ins, and it signs in nobody.
//
// Through a relay a sign-in counts only as the identity the relay names (`sign-ins.ts`, Rule 2), so no start is made
// there, and the icon goes to the relay's own sign-in.

import {
	arr,
	type Ctx,
	contribute,
	EpochMs,
	epochNow,
	epochPlus,
	type FacetHost,
	inArray,
	lte,
	method,
	nul,
	obj,
	PersonId,
	type PiRoamPrincipal,
	SignInId,
	type Static,
	str,
	Translations,
	union,
} from "@earendil-works/pi-roam/v1";
import {
	type HttpRequest,
	type HttpResponse,
	hashToken,
	newToken,
	People,
	PersonsRemoved,
} from "@earendil-works/pi-roam/v1/server";
import { browserLabel } from "./browser-label.ts";
import { RelayedIdentities, SIGN_IN_PREFIX, SignInFlow, SignInProviders, SignIns } from "./contract.server.ts";
import { HOME_SCREEN_STYLES, openPage, stepsPage } from "./home-screen-page.ts";
import { messages } from "./messages.ts";
import { pageLanguage } from "./page-language.ts";
import { signInPlugin } from "./plugin.ts";
import { mayLink } from "./providers.ts";
import { relayedOf } from "./relayed.ts";

/** How long a start is good: a day, as an icon added in the evening is opened the next morning. */
export const HOME_SCREEN_START_MS = 24 * 60 * 60_000;

/** The provider's name, and so its routes' prefix (`HOME_SCREEN_PATH`). */
export const HOME_SCREEN = "home-screen";

/** A start's person and the sign-in that made it. */
const Start = obj({ person: PersonId, signIn: SignInId });

/** One row per start not opened yet: its secret's hash, its person, the sign-in that made it and when it expires. */
export const HomeScreenStartsTable = signInPlugin.table("home-screen-starts", {
	version: 1,
	columns: { hash: str(), person: PersonId, signIn: SignInId, expiresAt: EpochMs },
	key: ["hash"],
	indexes: { by_expiry: ["expiresAt", "hash"], by_person: ["person", "hash"] },
});

/**
 * The starts (server only; it checks no caller): `mint`, a new one's secret for a sign-in of a person, `null` when that
 * sign-in may make none (`mayLink`); `redeem`, whose start a secret is, used up by its first match, `null` for one that
 * is unknown, used or expired or whose sign-in ended; `forget`, the starts of persons removed from the Pi.
 */
export const HomeScreenStarts = signInPlugin.local("home-screen-starts", {
	version: 1,
	params: {},
	members: {
		mint: method(Start, union([str(), nul()])),
		redeem: method(str(), union([Start, nul()])),
		forget: method(obj({ persons: arr(PersonId) })),
	},
});

/** Serves `HomeScreenStarts`, the `home-screen` provider and its step for removed persons on `host`. */
export function serveHomeScreen(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(HomeScreenStarts, (_params, self) => {
		const starts = self.table(HomeScreenStartsTable);
		const signIns = self.get(SignIns, {});
		const providers = self.registry(SignInProviders);
		return {
			mint: async ({ person, signIn }, ctx) => {
				if (!mayLink(await signIns.providerOf(signIn, ctx), providers.value)) return null;
				const secret = newToken();
				await self.tx(async (tx) => {
					const now = epochNow();
					// Those nobody opened: nothing else would ever take them.
					tx.deleteWhere(starts, (r) => lte(r.expiresAt, now));
					tx.put(starts, {
						hash: hashToken(secret),
						person,
						signIn,
						expiresAt: epochPlus(now, HOME_SCREEN_START_MS),
					});
					return null;
				}, ctx);
				return secret;
			},
			redeem: async (secret, ctx) => {
				const hash = hashToken(secret);
				// Read and used up in one transaction: two posts of one start sign in once.
				const row = await self.tx(async (tx) => {
					const found = await tx.get(starts, { hash });
					if (found !== undefined) tx.delete(starts, { hash });
					return found;
				}, ctx);
				if (row === undefined || row.expiresAt <= epochNow()) return null;
				const { person, signIn } = row;
				return (await signIns.providerOf(signIn, ctx)) === null ? null : { person, signIn };
			},
			forget: ({ persons }, ctx) =>
				self.tx(async (tx) => {
					tx.deleteWhere(starts, (r) => inArray(r.person, persons));
					return null;
				}, ctx),
		};
	});
	contribute(host, signInPlugin.id("home-screen"), (self) => {
		const starts = self.get(HomeScreenStarts, {});
		const translations = self.registry(Translations);
		const relays = self.registry(RelayedIdentities);
		self.contribute(PersonsRemoved, async (persons, context) => {
			await starts.forget({ persons: [...persons] }, context);
		});
		self.contribute(SignInProviders, {
			name: HOME_SCREEN,
			title: messages.message("homeScreen"),
			routes: {
				"GET /": async (request) => {
					const language = pageLanguage(request, translations.value);
					return stepsPage(request.nonce, messages.in(language), language.locale);
				},
				"GET /home-screen.css": async () => ({
					kind: "bytes",
					mime: "text/css; charset=utf-8",
					size: HOME_SCREEN_STYLES.length,
					inline: true,
					read: async (offset, length) => HOME_SCREEN_STYLES.subarray(offset, offset + length),
				}),
				"POST /start": async (request, ctx) => {
					// The server authenticated it: a Pi Roam principal (Chord types an HTTP route's principal as any app's).
					const me = ctx.principal as PiRoamPrincipal | undefined;
					if (me?.kind !== "person" || me.signIn === undefined) return answer(403, { refused: "signed-out" });
					if (relayedOf(relays.value, request).kind === "relayed") return answer(200, {});
					const start = await starts.mint({ person: me.person, signIn: me.signIn }, ctx);
					return start === null ? answer(403, { refused: "not-here" }) : answer(200, { start });
				},
				"GET /open": async (request) => {
					const language = pageLanguage(request, translations.value);
					return relaySignIn(request) ?? openPage(request.nonce, messages.in(language), language.locale);
				},
				"POST /open": async (request, ctx) => {
					// A trust boundary: anyone may post here.
					const body = (await request.json(4096)) as { readonly start?: unknown } | null;
					const start = typeof body?.start === "string" ? await starts.redeem(body.start, ctx) : null;
					const token =
						start === null ? undefined : await signInIcon(start, request.headers.get("user-agent"), ctx);
					return token === undefined ? answer(403, {}) : answer(200, { token });
				},
			},
		});

		/** Where an icon of a Pi opened through a relay signs in: the relay's own route, when it names who is behind it. */
		function relaySignIn(request: HttpRequest): HttpResponse | undefined {
			const relayed = relayedOf(relays.value, request);
			if (relayed.kind !== "relayed" || relayed.identity === undefined || relayed.identity.kind === "joining")
				return undefined;
			return { kind: "redirect", to: `${SIGN_IN_PREFIX}${relayed.source.route}/` };
		}
	});
}

/** An answer to one of the pages' posts, kept by no cache. */
function answer(status: number, value: Readonly<Record<string, string>>): HttpResponse {
	return { kind: "json", status, value, headers: { "Cache-Control": "no-store" } };
}

/**
 * Signs in the icon of start `start` (its `User-Agent` `userAgent`) as the start's person: its token, or `undefined`
 * when they, or the sign-in that made the start, went meanwhile.
 */
export async function signInIcon(
	start: Static<typeof Start>,
	userAgent: string | null,
	ctx: Ctx,
): Promise<string | undefined> {
	const { person } = start;
	const named = await (await ctx.get(People, {})).named({ person }, ctx);
	if (named === null) return undefined;
	const flow = await ctx.get(SignInFlow, {});
	const identity = { provider: HOME_SCREEN, subject: person };
	await flow.identify({ ...identity, person }, ctx);
	// No browser is named, as an icon runs in none; an iPad says it is a Mac.
	const device = /\b(iPhone|iPad|Macintosh)\b/.exec(userAgent ?? "")?.[1];
	const label = device === undefined ? browserLabel(userAgent) : device === "iPhone" ? device : "iPad";
	const done = await flow.complete({ ...identity, name: named.name, makes: "none", label, kind: "browser" }, ctx);
	if (done.kind !== "signed-in") return undefined;
	const signIns = await ctx.get(SignIns, {});
	// Ended between the redemption and now: End sign-ins ended those it found, and this one may have come right after.
	if ((await signIns.providerOf(start.signIn, ctx)) !== null) return done.issued.token;
	await signIns.revoke({ person, signIn: done.issued.signIn }, ctx);
	return undefined;
}
