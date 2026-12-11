// The owner rule of the Radius plugin: the Pi's Radius sign-in is the owner's, so only an owner signs the Pi in and
// only an owner makes a Radius model provider (its requests bill the owner's organization). A declaration policy the
// rungs can't express (an Admin need not be an owner), checked where it applies.

import { type Ctx, forbidden, type MessageData, type P4Principal, type PersonId } from "@earendil-works/p4/v1";
import { callerKey, OwnerAccess } from "@earendil-works/p4/v1/server";

/** Refuses `person` unless they are an owner, saying `message`. */
export async function ownerOnly(person: PersonId, message: MessageData, ctx: Ctx<P4Principal>): Promise<void> {
	// A caller key reads the person's id alone (the name is no part of it).
	const access = await ctx.get(OwnerAccess, { callerKey: callerKey({ kind: "person", person, name: "" }) });
	if (access.owner.value) return;
	throw forbidden("radius: only an owner may use the Pi's Radius sign-in", { message });
}
