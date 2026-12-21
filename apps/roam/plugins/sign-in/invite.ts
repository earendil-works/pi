// The invite provider (`invite`, target §10): redeems an invite link's token through the things layer's `People`.
// A newcomer is made and put in in one commit. A one-use link is spent only after their sign-in is issued; until then
// it stays marked with that person, so a failed sign-in spends nothing and a second post signs the same person in. Of
// two completions racing, only the one that spends the link keeps its sign-in (the other's is revoked and refused). A
// refusal for a browser signed in answers the person's name (`linkRefused`), so the page offers Pi instead of a fresh
// link.
//
// On a request a relay verified (`RelayedIdentities`), the redemption is for the identity the relay names: the person
// who has it, else a newcomer with it (a joiner's, which the relay made for that request and admits them by).

import {
	type Ctx,
	contribute,
	type FacetHost,
	INVITE_PATH,
	type PersonId,
	type PiRoamPrincipal,
	type Reference,
	reportError,
	type SignInId,
	type ThingId,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { Http, type HttpRequest, type HttpResponse, People, type Spent } from "@earendil-works/pi-roam/v1/server";
import { asRequested, baseRoutes } from "./base-routes.ts";
import { browserLabel } from "./browser-label.ts";
import {
	RelayedIdentities,
	type RelayedIdentity,
	type RelayedIdentitySource,
	SignInFlow,
	SignInProviders,
	SignIns,
} from "./contract.server.ts";
import { inviteLinkPage, linkAnswer, linkRefused, linkStylesheet, signedInPerson } from "./link-page.ts";
import { messages } from "./messages.ts";
import { signInPlugin } from "./plugin.ts";
import { maySignIn, type Relayed, relayedOf, signInAs } from "./relayed.ts";

/** The invite provider's name: the provider its sign-ins name. */
export const INVITE = "invite";

/**
 * Serves the invite provider on `host`: its title, and the page behind the base's invite address (`INVITE_PATH`, also
 * under the old prefix, `baseRoutes`, for invite links made and pages loaded before the upgrade; a page asked there
 * names its addresses there).
 */
export function serveInvite(host: FacetHost<PiRoamPrincipal>): void {
	contribute(host, signInPlugin.id("invite"), (self) => {
		const relays = self.registry(RelayedIdentities);
		const page = {
			public: true as const,
			handler: async (request: HttpRequest): Promise<HttpResponse> => ({
				kind: "html",
				body: inviteLinkPage(asRequested(INVITE_PATH, request.path), request.nonce),
			}),
		};
		// No routes under the providers' prefix: an invite link points at the base's address, served below.
		self.contribute(SignInProviders, { name: INVITE, title: messages.message("invite"), routes: {} });
		self.contribute(Http, {
			routes: baseRoutes({
				[`GET ${INVITE_PATH}`]: page,
				// The token in the path: a link through a relay (a sign-in on the way may lose a fragment).
				[`GET ${INVITE_PATH}:token`]: page,
				[`GET ${INVITE_PATH}link.css`]: { public: true, handler: linkStylesheet },
				[`POST ${INVITE_PATH}`]: { public: true, handler: (request, ctx) => redeem(relays.value, request, ctx) },
			}),
		});
	});
}

/**
 * The page's post (see `redemption`). A redemption for a joining identity is answered once its relay was told
 * (`RelayedIdentitySource.joined`): the relay may hold the answer until its own side caught up.
 */
async function redeem(
	relays: ReadonlyMap<string, RelayedIdentitySource>,
	request: HttpRequest,
	ctx: Ctx,
): Promise<HttpResponse> {
	const relayed = relayedOf(relays, request);
	const done = await redemption(relayed, request, ctx);
	if (done.kind === "answer") return done.response;
	if (relayed.kind === "relayed" && relayed.identity?.kind === "joining") {
		await relayed.source.joined(relayed.identity, ctx);
	}
	return linkAnswer(done.open, done.token);
}

/**
 * What a post came to: a link redeemed (where it opens, and the token of a sign-in made for it), or any other answer
 * (a refusal, a question).
 */
type Redemption =
	| { readonly kind: "opened"; readonly open: string; readonly token?: string }
	| { readonly kind: "answer"; readonly response: HttpResponse };

/** `response` as a redemption's answer. */
function answer(response: HttpResponse): Redemption {
	return { kind: "answer", response };
}

/**
 * The redemption of the page's post `request` (`relayed`, as the relays say): the link's token, and a newcomer's
 * name (see the file's head). A browser signed in joins as itself; on a relayed request anyone else redeems for the
 * identity the relay names: as the person who has it, else as a newcomer with it. The owner signs in through the
 * relay's route, never by a link.
 */
async function redemption(relayed: Relayed, request: HttpRequest, ctx: Ctx): Promise<Redemption> {
	const body = (await request.json()) as { readonly token?: unknown; readonly name?: unknown } | null;
	// A trust boundary: anyone may post here.
	if (typeof body?.token !== "string") return answer(linkRefused(undefined, "invalid"));
	const name = postedName(body.name);
	if (name.kind === "bad") return answer({ kind: "error", status: 400 });
	const link = body.token;
	const signedIn = await signedInPerson(ctx);
	if (signedIn !== undefined) {
		const joined = await (await ctx.get(People, {})).redeemInvite({ link, person: signedIn.person }, ctx);
		if (joined.kind === "joined") return { kind: "opened", open: open(joined) };
		return answer(linkRefused(signedIn, joined.kind === "refused" ? joined.reason : "invalid"));
	}
	const label = browserLabel(request.headers.get("user-agent"));
	if (relayed.kind === "unrelayed") return newcomer(link, name, undefined, label, ctx);
	const { identity } = relayed;
	if (identity === undefined || identity.kind === "owner" || !(await maySignIn(identity, ctx))) {
		return answer(linkRefused(undefined, "invalid"));
	}
	const { provider, subject } = identity;
	const known = await (await ctx.get(SignInFlow, {})).personOf({ provider, subject }, ctx);
	return known === null
		? newcomer(link, name, { provider, subject }, label, ctx)
		: joinAs(link, known, identity, label, ctx);
}

/** An identity to sign in as: the provider and the subject it proved. */
type Identity = { readonly provider: string; readonly subject: string };

/**
 * Redeems `link` for `person`, the person relayed identity `identity` is, and signs them in as it (browser `label`,
 * `signInAs`).
 */
async function joinAs(
	link: string,
	person: PersonId,
	identity: RelayedIdentity,
	label: string,
	ctx: Ctx,
): Promise<Redemption> {
	const joined = await (await ctx.get(People, {})).redeemInvite({ link, person }, ctx);
	if (joined.kind !== "joined") {
		return answer(linkRefused(undefined, joined.kind === "refused" ? joined.reason : "invalid"));
	}
	const token = await signInAs(identity, label, ctx);
	// The person gone meanwhile, or an admission ended: as an unknown link.
	if (token === undefined) return answer(linkRefused(undefined, "invalid"));
	return { kind: "opened", open: open(joined), token };
}

/**
 * Redeems `link` for a newcomer (asked for `name` when none came) and signs them in (browser `label`) as `identity`, a
 * relayed identity no one has yet, or else as their own invite identity (`invite`, the new person's id).
 */
async function newcomer(
	link: string,
	name: PostedName,
	identity: Identity | undefined,
	label: string,
	ctx: Ctx,
): Promise<Redemption> {
	const people = await ctx.get(People, {});
	const made = await people.redeemInvite(name.kind === "named" ? { link, name: name.name } : { link }, ctx);
	if (made.kind === "asks") return answer({ kind: "json", value: { ask: { note: made.note } } });
	if (made.kind === "refused") return answer(linkRefused(undefined, made.reason));
	if (made.kind !== "made") return answer(linkRefused(undefined, "invalid"));
	const { provider, subject } = identity ?? { provider: INVITE, subject: made.person };
	const flow = await ctx.get(SignInFlow, {});
	await flow.identify({ provider, subject, person: made.person }, ctx);
	const done = await flow.complete({ provider, subject, name: made.name, makes: "none", label, kind: "browser" }, ctx);
	// The person gone meanwhile, or another completion of the link won: as used up.
	if (done.kind !== "signed-in") return answer(linkRefused(undefined, "invalid"));
	if (!made.several && !(await spent(people, link, made.person, done.issued.signIn, ctx))) {
		return answer(linkRefused(undefined, "invalid"));
	}
	return { kind: "opened", open: open(made), token: done.issued.token };
}

/** The longest name a newcomer may give, as `Person` takes it. */
const NAME_MAX = 200;

const NONE = { kind: "none" } as const;
const BAD = { kind: "bad" } as const;

/** The name a newcomer posted (see `postedName`). */
type PostedName =
	| { readonly kind: "none" }
	| { readonly kind: "named"; readonly name: string }
	| { readonly kind: "bad" };

/**
 * The name a newcomer posted, at the trust boundary: none, a text of 1 to `NAME_MAX` characters once trimmed (the name
 * they are made with), or anything else (`bad`).
 */
function postedName(value: unknown): PostedName {
	if (value === undefined) return NONE;
	if (typeof value !== "string") return BAD;
	const name = value.trim();
	return name.length === 0 || name.length > NAME_MAX ? BAD : { kind: "named", name };
}

/**
 * Spends one-use `link` for `person`, whose sign-in `signIn` was just issued: whether this completion won. A lost spend
 * (another completion spent it first) or a spend that fails revokes the sign-in, which no browser got: only the
 * completion that spends the link keeps one. A failure is thrown on as it was.
 */
async function spent(
	people: Reference<typeof People>,
	link: string,
	person: PersonId,
	signIn: SignInId,
	ctx: Ctx,
): Promise<boolean> {
	const revoke = async () => (await ctx.get(SignIns, {})).revoke({ person, signIn }, ctx);
	let answer: Spent;
	try {
		answer = await people.spendInvite({ link, person }, ctx);
	} catch (error) {
		await revoke().catch((cause: unknown) =>
			reportError("sign-in: an invite's undelivered sign-in could not be revoked", cause, ctx),
		);
		throw error;
	}
	if (answer.kind === "lost") await revoke();
	return answer.kind === "spent";
}

/**
 * Where a redeemed link opens: the workspace's address, its full path of ids from Pi (`path`), or its thing's there
 * (`/t/<thing>`), naming no app or view: the page host resolves what draws it.
 */
function open({ path, thing }: { readonly path: readonly WorkspaceId[]; readonly thing: ThingId }): string {
	const workspace = `/w/${path.map(encodeURIComponent).join("/")}`;
	return thing === "" ? workspace : `${workspace}/t/${encodeURIComponent(thing)}`;
}
