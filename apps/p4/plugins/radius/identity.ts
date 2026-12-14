// Who a bearer is at Radius (`GET /v1/context`): the principal, its organization (id and the name to show) and the
// person's name to show. The Pi's sign-in reads it when it is set and checks it again for every new bearer its Radius
// account answers. The answer is wire input, checked; every failure is a problem in plain words (`problems.ts`), its
// status alone (Radius's body is never read).

import { type Context, obj, opt, str } from "@earendil-works/p4/v1";
import { messages } from "./messages.ts";
import { radiusError } from "./problems.ts";
import { checked, open, radiusRequest } from "./radius-api.ts";

/** Who a bearer is at Radius: the principal's id, its organization's id and name, and the person's name to show. */
export type Identity = {
	readonly principal: string;
	readonly organization: string;
	readonly organizationName: string;
	readonly user: string;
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
		user: actor.email ?? actor.name ?? actor.principal_id,
	};
}
