// The owner rule of the Radius plugin: the Pi's sign-in to Radius is the owner's (it bills the owner's organization and
// opens the Pi to the owner's Radius account), so only an owner signs it in, picks its Radius account or signs it out,
// and changes what uses it. A declaration policy the rungs can't express (an Admin need not be an owner), checked where it
// applies.

import { type Ctx, forbidden, type MessageData, type P4Principal, type PersonId } from "@earendil-works/p4/v1";
import { callerKey, OwnerAccess } from "@earendil-works/p4/v1/server";

/** Refuses `person` unless they are an owner, saying `message`. */
export async function ownerOnly(person: PersonId, message: MessageData, ctx: Ctx<P4Principal>): Promise<void> {
	// A caller key reads the person's id alone (the name is no part of it).
	const access = await ctx.get(OwnerAccess, { callerKey: callerKey({ kind: "person", person, name: "" }) });
	if (access.owner.value) return;
	throw forbidden("radius: only an owner may change the Pi's sign-in to Radius", { message });
}
