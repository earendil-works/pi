// The invite provider (`invite`; target §10): an invite link's page (`Workspace.invite` answers its path, the secret
// after `#`) posts the fragment's token; the route redeems it through the things store, which checks it again and puts
// the redeemer in as the link says. A browser signed in as a person who exists (its bearer token) is put in as that
// person and keeps its sign-in. An anonymous one names itself first: posted without a name, the link is only checked
// and the route answers that it asks (with the inviter's note, which the page offers); posted with one, the redemption
// makes the new person with that name and puts them in in one commit, then `SignInFlow` issues their sign-in (the
// identity `invite`/<their id>, mapped to them first), then a one-use link is spent. Until then it stays marked with
// that person, so a failed sign-in spends nothing and a second post signs the same person in, asked for no name; of two
// completions racing, only the one that spends the link keeps its sign-in (the other's is revoked and refused, as one
// whose spend fails). The page keeps the token and opens the workspace at its full path; a refusal answers 403 with its
// reason (`RefusalReason`), which the page words.

import {
	type Ctx,
	contribute,
	type FacetHost,
	type P4Principal,
	type PersonId,
	type Reference,
	reportError,
	type SignInId,
	type ThingId,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import type { HttpResponse } from "@earendil-works/p4/v1/server";
import { INVITE_PATH, type RefusalReason, type Spent, ThingsStore } from "../things/contract.server.ts";
import { browserLabel } from "./browser-label.ts";
import { SignInFlow, SignInProviders, SignIns } from "./contract.server.ts";
import { inviteLinkPage, linkAnswer, linkStylesheet } from "./link-page.ts";
import { messages } from "./messages.ts";
import { signInPlugin } from "./plugin.ts";

/** The invite provider's name, and so its routes' prefix (`INVITE_PATH`). */
export const INVITE = "invite";

/** Serves the invite provider on `host`. */
export function serveInvite(host: FacetHost<P4Principal>): void {
	contribute(host, signInPlugin.id("invite"), (self) => {
		self.contribute(SignInProviders, {
			name: INVITE,
			title: messages.message("invite"),
			routes: {
				"GET /": async (request) => ({ kind: "html", body: inviteLinkPage(INVITE_PATH, request.nonce) }),
				"GET /link.css": linkStylesheet,
				"POST /": async (request, ctx) => {
					const body = (await request.json()) as { readonly token?: unknown; readonly name?: unknown } | null;
					// A trust boundary: anyone may post here.
					if (typeof body?.token !== "string") return refused("invalid");
					const name = postedName(body.name);
					if (name.kind === "bad") return { kind: "error", status: 400 };
					const link = body.token;
					const store = await ctx.get(ThingsStore, {});
					const signedIn = await personOf(ctx, store);
					if (signedIn !== undefined) {
						const joined = await store.redeemInvite({ link, person: signedIn }, ctx);
						if (joined.kind === "joined") return linkAnswer(open(joined));
						return refused(joined.kind === "refused" ? joined.reason : "invalid");
					}
					const made = await store.redeemInvite(name.kind === "named" ? { link, name: name.name } : { link }, ctx);
					if (made.kind === "asks") return { kind: "json", value: { ask: { note: made.note } } };
					if (made.kind === "refused") return refused(made.reason);
					if (made.kind !== "made") return refused("invalid");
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
					if (done.kind !== "signed-in") return refused("invalid");
					if (!made.several && !(await spent(store, link, made.person, done.issued.signIn, ctx))) {
						return refused("invalid");
					}
					return linkAnswer(open(made), done.issued.token);
				},
			},
		});
	});
}

/** A refused link's answer: 403 with its reason, which the link's page words. */
function refused(reason: RefusalReason): HttpResponse {
	return { kind: "json", status: 403, value: { refused: reason } };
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
	store: Reference<typeof ThingsStore>,
	link: string,
	person: PersonId,
	signIn: SignInId,
	ctx: Ctx,
): Promise<boolean> {
	const revoke = async () => (await ctx.get(SignIns, {})).revoke({ person, signIn }, ctx);
	let answer: Spent;
	try {
		answer = await store.spendInvite({ link, person }, ctx);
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

/**
 * The person the request is signed in as, if it is a person's sign-in and the person still exists (a browser signed in
 * as a removed person redeems as an anonymous one).
 */
async function personOf(ctx: Ctx, store: Reference<typeof ThingsStore>): Promise<PersonId | undefined> {
	// The server authenticated it: a p4 principal (Chord types an HTTP route's principal as any app's).
	const me = ctx.principal as P4Principal | undefined;
	if (me?.kind !== "person") return undefined;
	return (await store.persons.one.page({ person: me.person }, 1, ctx)).items.length > 0 ? me.person : undefined;
}
