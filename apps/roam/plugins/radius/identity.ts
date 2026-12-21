// Who a bearer is at Radius (`GET /v1/context`): the principal, its organization and the person's name to show.
// The Pi's sign-in reads it when set and checks it again for every new bearer. The answer is wire input, checked; a
// failure becomes a problem from its status alone (Radius's body is never read). Radius's context names no person
// (only the principal's id, `usr_…`, which is never shown): their name is their member's at Radius
// (`GET /v1/organizations/<organization>/members/<user>`, which every member may read of themselves).

import { type Context, obj, opt, str } from "@earendil-works/pi-roam/v1";
import { messages } from "./messages.ts";
import { radiusError } from "./problems.ts";
import { checked, open, radiusRequest } from "./radius-api.ts";

/**
 * Who a bearer is at Radius: the principal's id, its organization's id and name, and the person's name to show (`null`:
 * the context named nobody).
 */
export type Identity = {
	readonly principal: string;
	readonly organization: string;
	readonly organizationName: string;
	readonly user: string | null;
};

/** Whom an access token authenticates at Radius: the principal's id and its organization's (as a relay names them). */
export type Principal = Pick<Identity, "principal" | "organization">;

/** `GET /v1/context`'s answer (the fields read here; the names when Radius gives them). */
const ContextAnswer = open(
	obj({
		actor: open(obj({ principal_id: str({ min: 1 }), email: opt(str()), name: opt(str()) })),
		organization: open(obj({ id: str({ min: 1 }), name: opt(str()) })),
	}),
);

/** Who `bearer` is at `gateway`; 401 says Radius refused it. */
export async function identityOf(gateway: string, bearer: string, context: Context): Promise<Identity> {
	const response = await radiusRequest(gateway, bearer, "GET", "/v1/context", context);
	if (response.status === 401) throw radiusError(messages.message("sessionEnded"), "Radius answered 401");
	if (!response.ok) throw radiusError(messages.message("radiusFailed"), `Radius answered ${response.status}`);
	const answer: unknown = await response.json().catch(() => {
		throw radiusError(messages.message("radiusFailed"), `Radius answered ${response.status}, not JSON`);
	});
	const { actor, organization } = checked(ContextAnswer, answer);
	return {
		principal: actor.principal_id,
		organization: organization.id,
		organizationName: organization.name ?? organization.id,
		user: actor.email ?? actor.name ?? null,
	};
}

/** `GET /v1/organizations/<organization>/members/<user>`'s answer (the fields read here). */
const MemberAnswer = open(obj({ member: open(obj({ email: opt(str()), display_name: opt(str()) })) }));

/**
 * The name to show of `who` (a user principal) at `gateway`: their member's display name, else their email; `null`
 * when Radius has neither, refuses (a service account is no member) or fails: a name is never worth failing a sign-in.
 */
export async function memberNameOf(
	gateway: string,
	bearer: string,
	who: Principal,
	context: Context,
): Promise<string | null> {
	const path = `/v1/organizations/${encodeURIComponent(who.organization)}/members/${encodeURIComponent(who.principal)}`;
	try {
		const response = await radiusRequest(gateway, bearer, "GET", path, context);
		if (!response.ok) {
			await response.body?.cancel().catch(() => {});
			return null;
		}
		const { member } = checked(MemberAnswer, await response.json());
		return member.display_name?.trim() || member.email?.trim() || null;
	} catch (error) {
		if (context.abortSignal?.aborted === true) throw error;
		return null;
	}
}
