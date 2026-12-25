// The relays' identities (`RelayedIdentities`, target §10): who stands behind a request a relay verified, and the
// relay's sign-in route that signs that person in. Pi Roam's page starts only with a sign-in token in its origin's
// storage, and a relay may carry no cookie, so the route's page posts back to it and keeps the token the answer brings.
//
// The route signs in the owner as the machine's owner; an identity as the person who has it (made by its provider
// before: the route makes no one), when they have a role (`RolePersons`); an admission likewise, only while one of its
// sign-ins lives (a browser that lost its token). An identity unknown here or without a role is told whom to ask; a
// request naming no one, or only a joining identity (the invite page's alone), is refused.

import { createHash } from "node:crypto";
import {
	type Ctx,
	type FacetHost,
	keyedEntries,
	PI_WORKSPACE,
	type PiRoamPrincipal,
	SIGN_IN_STORAGE,
	type SignInId,
	until,
} from "@earendil-works/pi-roam/v1";
import { type HttpRequest, type HttpResponse, People, RolePersons } from "@earendil-works/pi-roam/v1/server";
import { browserLabel } from "./browser-label.ts";
import {
	RelayedIdentities,
	type RelayedIdentity,
	type RelayedIdentitySource,
	SignInFlow,
	type SignInRoute,
	SignIns,
} from "./contract.server.ts";
import { PAGE_STYLESHEETS } from "./link-page.ts";
import { messages } from "./messages.ts";
import { nameIssued } from "./names.ts";

/**
 * What stands behind a request as the relays say: no relay with identities verified it (`unrelayed`), or one did
 * (`relayed`), with the identity it names (`undefined`: no one).
 */
export type Relayed =
	| { readonly kind: "unrelayed" }
	| {
			readonly kind: "relayed";
			readonly source: RelayedIdentitySource;
			readonly identity: RelayedIdentity | undefined;
	  };

/** Serves `RelayedIdentities` on `host`: one source per relay, a second of one relay reported, the first kept. */
export function serveRelayed(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(RelayedIdentities, {
		compose: (table, { report }) => {
			const byRelay = keyedEntries(table, (source) => ({ [source.relay]: source }), report);
			return new Map([...byRelay].map(([relay, { value }]) => [relay, value] as const));
		},
	});
}

/** What `relays` (the registry's value) say stands behind `request` (see `Relayed`). */
export function relayedOf(relays: ReadonlyMap<string, RelayedIdentitySource>, request: HttpRequest): Relayed {
	if (request.provenance.kind !== "relayed") return UNRELAYED;
	const source = relays.get(request.provenance.relay);
	return source === undefined ? UNRELAYED : { kind: "relayed", source, identity: source.identityOf(request) };
}

const UNRELAYED: Relayed = { kind: "unrelayed" };

/**
 * Route `key` (`"<METHOD> <path>"`) of the relay in `relays` whose route is named `name`, served at `at`: its page
 * (`GET /`), which posts back to `at`, or the page's post (`POST /`), which signs in (see the file's head);
 * `undefined` for any other.
 */
export function relayedRoute(
	relays: ReadonlyMap<string, RelayedIdentitySource>,
	name: string,
	key: string,
	at: string,
): SignInRoute | undefined {
	for (const source of relays.values()) {
		if (source.route !== name) continue;
		if (key === "GET /") return async (request) => pageOf(source, request, at);
		if (key === "POST /") return (request, ctx) => signIn(source, request, ctx);
	}
	return undefined;
}

/** The page's headers: never cached (its answer depends on who the relay says is asking). */
const NO_STORE = { "Cache-Control": "no-store" } as const;

/** Who relay `source` says stands behind `request`, when it verified it and names one who may sign in here. */
function identityOf(source: RelayedIdentitySource, request: HttpRequest): RelayedIdentity | undefined {
	if (request.provenance.kind !== "relayed" || request.provenance.relay !== source.relay) return undefined;
	const identity = source.identityOf(request);
	return identity?.kind === "joining" ? undefined : identity;
}

/**
 * The route's page for `request`, posting to `at`: refused (403) unless `source` names someone who may sign in here.
 */
function pageOf(source: RelayedIdentitySource, request: HttpRequest, at: string): HttpResponse {
	return identityOf(source, request) === undefined
		? { kind: "error", status: 403 }
		: { kind: "html", body: page(at, request.nonce), headers: NO_STORE };
}

/**
 * The page's post: a sign-in of whom `source` names behind `request`, its token; no one known with a role is told
 * whom to ask (403 `no-access` with the owner's name); anyone else is refused (403).
 */
async function signIn(source: RelayedIdentitySource, request: HttpRequest, ctx: Ctx): Promise<HttpResponse> {
	const identity = identityOf(source, request);
	if (identity === undefined) return { kind: "error", status: 403 };
	const label = browserLabel(request.headers.get("user-agent"));
	const token =
		identity.kind === "owner" ? await ownerSignIn(identity, label, ctx) : await identitySignIn(identity, label, ctx);
	if (token !== undefined) return { kind: "json", value: { token, open: "/" }, headers: NO_STORE };
	const owner = await (await ctx.get(People, {})).owner({}, ctx);
	return { kind: "json", status: 403, value: { refused: "no-access", owner: owner.name }, headers: NO_STORE };
}

/**
 * A sign-in of the machine's owner as relayed identity `identity`: its token. The owner is never removed, so the
 * identity needs no person of its own.
 */
async function ownerSignIn(identity: RelayedIdentity, label: string, ctx: Ctx): Promise<string> {
	const people = await ctx.get(People, {});
	const signIns = await ctx.get(SignIns, {});
	const owner = await people.owner({}, ctx);
	const { provider, subject } = identity;
	const { token } = await signIns.issue({ ...owner, provider, subject, label, kind: "browser" }, ctx);
	await nameIssued(owner.name, () => people.owner({}, ctx), signIns, ctx);
	return token;
}

/**
 * A sign-in of the person who has identity `identity`, when it may sign in (`maySignIn`) and they have a role
 * (`RolePersons`, held for this sign-in alone: nothing computes it between sign-ins), all read before anything is
 * written: its token, or `undefined` (no such person, no role).
 */
async function identitySignIn(identity: RelayedIdentity, label: string, ctx: Ctx): Promise<string | undefined> {
	if (!(await maySignIn(identity, ctx))) return undefined;
	const { provider, subject } = identity;
	const person = await (await ctx.get(SignInFlow, {})).personOf({ provider, subject }, ctx);
	if (person === null) return undefined;
	const roles = await ctx.get(RolePersons, { workspace: PI_WORKSPACE });
	if (!(await until(roles.persons, () => true, ctx)).includes(person)) return undefined;
	return signInAs(identity, label, ctx);
}

/**
 * Whether relayed identity `identity` may be signed in now: an admission only while one of its sign-ins lives (one
 * read of the first two), so a sign-in ended (signed out, ended by an owner) is never made again under the relay's
 * word before the relay heard; any other always.
 */
export async function maySignIn(identity: RelayedIdentity, ctx: Ctx): Promise<boolean> {
	return identity.kind !== "admission" || (await livesBesides(identity, undefined, ctx));
}

/**
 * A sign-in of the person who has relayed identity `identity` (browser `label`): its token, or `undefined` (no such
 * person, or gone). An admission's sign-in stands only while another of its sign-ins still lives once it was made:
 * its last one ended between `maySignIn` and the issue (signed out, End sign-ins) ends this one too.
 */
export async function signInAs(identity: RelayedIdentity, label: string, ctx: Ctx): Promise<string | undefined> {
	const { provider, subject } = identity;
	const done = await (await ctx.get(SignInFlow, {})).complete(
		{ provider, subject, name: subject, makes: "none", label, kind: "browser" },
		ctx,
	);
	if (done.kind !== "signed-in") return undefined;
	const { signIn, token } = done.issued;
	if (identity.kind !== "admission" || (await livesBesides(identity, signIn, ctx))) return token;
	await (await ctx.get(SignIns, {})).revoke({ person: done.person, signIn }, ctx);
	return undefined;
}

/** Whether a sign-in of `identity` other than `signIn` lives (one read of the first two of its sign-ins). */
async function livesBesides(identity: RelayedIdentity, signIn: SignInId | undefined, ctx: Ctx): Promise<boolean> {
	const { provider, subject } = identity;
	const first = await (await ctx.get(SignIns, {})).rows.ofIdentity.page({ provider, subject }, 2, ctx);
	return first.items.some((row) => row.signIn !== signIn);
}

/** Where the owner's name goes in the no-access words: a text no name or translation holds. */
const SLOT = "\u0000";

/**
 * The page's one inline stylesheet, applied before anything else draws (the fonts and tokens arrive after the script,
 * which starts the post without waiting for them): its words centred both ways in Pi Roam's canvas and text colours,
 * light or dark as the system is, the tokens' own values once they load and their values as fallbacks until then (so
 * no white flash in the dark); no motion.
 */
const STYLE =
	":root{color-scheme:light dark;background:var(--semantic-color-background-canvas,oklch(99.14% 0 0));" +
	"color:var(--semantic-color-text-primary,oklch(17.76% 0 0));" +
	"font:var(--semantic-typography-ui-primary,400 1rem/1.5rem system-ui,sans-serif)}" +
	"@media (prefers-color-scheme:dark){:root{background:var(--semantic-color-background-canvas,oklch(22.27% 0 0));" +
	"color:var(--semantic-color-text-primary,oklch(97.31% 0 0))}}" +
	"body{box-sizing:border-box;display:grid;place-items:center;min-height:100vh;min-height:100dvh;margin:0;padding:1.5rem}" +
	"#status{max-width:28rem;margin:0;text-align:center}";

/** What the page's CSP needs for `STYLE`: its hash (no other inline style), added to every page's `style-src`. */
export const RELAYED_PAGE_CSP: Readonly<Record<string, readonly string[]>> = {
	"style-src": [`'sha256-${createHash("sha256").update(STYLE).digest("base64")}'`],
};

/**
 * The route's page at `path` (centred in the page's colours, `STYLE`): "Signing in…" while its script (the response's
 * `nonce`) posts to the route, keeps the token the answer brings and opens the held route directly, saving a page load
 * and a second connection; no access says whom to ask, another failure says to reload. In English (the first
 * catalog): no server-made page picks a language yet.
 */
function page(path: string, nonce: string): string {
	return [
		"<!doctype html>",
		'<html lang="en">',
		'<meta charset="utf-8">',
		'<meta name="viewport" content="width=device-width, initial-scale=1">',
		'<meta name="color-scheme" content="light dark">',
		"<title>Pi Roam</title>",
		`<style>${STYLE}</style>`,
		`<p id=status>${messages("signingIn")}</p>`,
		`<script nonce="${nonce}">`,
		"const status = document.getElementById('status');",
		`fetch(${JSON.stringify(path)}, { method: 'POST' })`,
		"  .then((r) => (r.ok || r.status === 403 ? r.json().catch(() => undefined) : undefined), () => undefined)",
		"  .then((answer) => {",
		`    if (typeof answer?.token === 'string') { localStorage.setItem(${JSON.stringify(SIGN_IN_STORAGE)}, answer.token);`,
		// A fragment is untrusted. Keep the origin fixed and take only a path and query that round-trip unchanged
		// (no dot segments, backslashes or fragment), never a protocol-relative URL or a service route like sign-in.
		"      const route = new URLSearchParams(location.hash.slice(1)).get('route');",
		"      if (route?.startsWith('/') && route.length <= 2048 && !route.startsWith('//') && !route.startsWith('/_')) {",
		"        const url = new URL(location.origin + route);",
		"        if (url.pathname + url.search === route) { location.replace(url.href); return; }",
		"      }",
		"      location.replace(answer.open); return; }",
		"    if (answer?.refused === 'no-access' && typeof answer.owner === 'string') {",
		`      status.textContent = ${JSON.stringify(messages("noAccess", SLOT))}.split('\\u0000').join(answer.owner); return; }`,
		`    status.textContent = ${JSON.stringify(messages("relayedSignInFailed"))}; });`,
		"</script>",
		// Start the post without waiting for either stylesheet over the relay.
		...PAGE_STYLESHEETS.map((href) => `<link rel="stylesheet" href="${href}">`),
	].join("\n");
}
