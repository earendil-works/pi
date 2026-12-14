// The invite provider (`invite`; target §10): an invite link's page (`Workspace.invite` answers its path, the secret
// after `#`) posts the fragment's token; the route redeems it through the things layer's `People`, which checks it
// again and puts the redeemer in as the link says. A browser signed in as a person who exists (its bearer token) is put
// in as that person and keeps its sign-in. An anonymous one names itself first: posted without a name, the link is only
// checked and the route answers that it asks (with the inviter's note, which the page offers); posted with one, the
// redemption makes the new person with that name and puts them in in one commit, then `SignInFlow` issues their sign-in
// (the identity `invite`/<their id>, mapped to them first), then a one-use link is spent. Until then it stays marked
// with that person, so a failed sign-in spends nothing and a second post signs the same person in, asked for no name;
// of two completions racing, only the one that spends the link keeps its sign-in (the other's is revoked and refused,
// as one whose spend fails). The page keeps the token and opens the workspace at its full path; a refusal answers 403
// with its reason (`RefusalReason`), which the page words, and for a browser signed in the person's name
// (`linkRefused`), so the page offers Pi instead of a fresh link.

import {
	type Ctx,
	contribute,
	type FacetHost,
	INVITE_PATH,
	type P4Principal,
	type PersonId,
	type Reference,
	reportError,
	type SignInId,
	type ThingId,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { Http, type HttpRequest, type HttpResponse, People, type Spent } from "@earendil-works/p4/v1/server";
import { browserLabel } from "./browser-label.ts";
import { SignInFlow, SignInProviders, SignIns } from "./contract.server.ts";
import { inviteLinkPage, linkAnswer, linkRefused, linkStylesheet, signedInPerson } from "./link-page.ts";
import { messages } from "./messages.ts";
import { signInPlugin } from "./plugin.ts";

/** The invite provider's name: the provider its sign-ins name. */
export const INVITE = "invite";

/** Serves the invite provider on `host`: its title, and the page behind the base's invite address (`INVITE_PATH`). */
export function serveInvite(host: FacetHost<P4Principal>): void {
	contribute(host, signInPlugin.id("invite"), (self) => {
		// No routes under the providers' prefix: an invite link points at the base's address, served below.
		self.contribute(SignInProviders, { name: INVITE, title: messages.message("invite"), routes: {} });
		self.contribute(Http, {
			routes: {
				[`GET ${INVITE_PATH}`]: {
					public: true,
					handler: async (request) => ({ kind: "html", body: inviteLinkPage(INVITE_PATH, request.nonce) }),
				},
				[`GET ${INVITE_PATH}link.css`]: { public: true, handler: linkStylesheet },
				[`POST ${INVITE_PATH}`]: { public: true, handler: redeem },
			},
		});
	});
}

/** The page's post: the link's token, and a newcomer's name (see the file's head). */
async function redeem(request: HttpRequest, ctx: Ctx): Promise<HttpResponse> {
	const body = (await request.json()) as { readonly token?: unknown; readonly name?: unknown } | null;
	// A trust boundary: anyone may post here.
	if (typeof body?.token !== "string") return linkRefused(undefined, "invalid");
	const name = postedName(body.name);
	if (name.kind === "bad") return { kind: "error", status: 400 };
	const link = body.token;
	const people = await ctx.get(People, {});
	const signedIn = await signedInPerson(ctx);
	if (signedIn !== undefined) {
		const joined = await people.redeemInvite({ link, person: signedIn.person }, ctx);
		if (joined.kind === "joined") return linkAnswer(open(joined));
		return linkRefused(signedIn, joined.kind === "refused" ? joined.reason : "invalid");
	}
	const made = await people.redeemInvite(name.kind === "named" ? { link, name: name.name } : { link }, ctx);
	if (made.kind === "asks") return { kind: "json", value: { ask: { note: made.note } } };
	if (made.kind === "refused") return linkRefused(undefined, made.reason);
	if (made.kind !== "made") return linkRefused(undefined, "invalid");
	const flow = await ctx.get(SignInFlow, {});
	await flow.identify({ provider: INVITE, subject: made.person, person: made.person }, ctx);
	const done = await flow.complete(
		{
			provider: INVITE,
			subject: made.person,
			name: made.name,
			makes: "none",
			label: browserLabel(request.headers.get("user-agent")),
			kind: "browser",
		},
		ctx,
	);
	// The person gone meanwhile, or another completion of the link won: as used up.
	if (done.kind !== "signed-in") return linkRefused(undefined, "invalid");
	if (!made.several && !(await spent(people, link, made.person, done.issued.signIn, ctx))) {
		return linkRefused(undefined, "invalid");
	}
	return linkAnswer(open(made), done.issued.token);
}

/** The longest name a newcomer may give, as `Person` takes it. */
const NAME_MAX = 200;

const NONE = { kind: "none" } as const;
const BAD = { kind: "bad" } as const;

/**
 * The name a newcomer posted, at the trust boundary: none, a text of 1 to `NAME_MAX` characters once trimmed (the name
 * they are made with), or anything else (`bad`).
 */
function postedName(
	value: unknown,
): { readonly kind: "none" } | { readonly kind: "named"; readonly name: string } | { readonly kind: "bad" } {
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
