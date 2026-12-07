// A thing held through an interface on the server (target §7): `thingAs(self, I)` in an object factory (the kinds' and
// the interfaces' registries and `Things` its declared dependencies) answers a holder; `await asI({ workspace, thing },
// ctx)` holds the thing as `I` in call scope, a consumer naming only the interface. Each call: the kind from an
// authority, never the caller (the caller's answer for the thing; for the server, which sees every thing, the store's
// row when no plugin registers its kind, so that absence is told), its registration on the server, and the binding
// selected by identities: the newest version the server binds whose implemented interface identity is the requested one
// (name, version, fingerprint), the installed owner not declaring that version otherwise; then the real object at that
// version (`ctx.get` of its contract), admitted by the kind's own ticks, typed as the interface. No facade, no second
// admission. A refusal is a `PluginError` naming the party to update (`binding.ts`): `UNINSTALLED`, `INTERFACE_VERSION`
// (no served version implements the requested one), `INTERFACE_MISMATCH` (the same version with another identity). A
// holder reports `INTERFACE_VERSION` and `INTERFACE_MISMATCH` once per registration of the kind; `UNINSTALLED` isn't
// reported.

import {
	type Ctx,
	forbidden,
	type KindName,
	type P4Principal,
	reportError,
	type Self,
	type ThingId,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { selectBinding } from "./binding.ts";
import { callerOfPrincipal, SERVER } from "./callers.ts";
import { type RegisteredKind, ThingInterfaces, ThingKinds, Things, ThingsStore } from "./contract.server.ts";
import { callerKeyOf } from "./contract.ts";
import type { ThingInterface } from "./interface.ts";
import type { InterfaceRef } from "./interface-ref.ts";
import type { IdOf } from "./kind.ts";
import { messages } from "./messages.ts";

/** A thing held as interface `I` in call scope: where it is held, and the call's context (whose caller holds it). */
export type InterfaceHolder<I extends ThingInterface> = (
	params: { readonly workspace: WorkspaceId; readonly thing: IdOf<I> },
	ctx: Ctx<P4Principal>,
) => Promise<InterfaceRef<I>>;

/**
 * Holds things as `Interface` from an object factory's `self` (its registries and `Things` declared dependencies): see
 * the file's head.
 */
export function thingAs<I extends ThingInterface>(
	self: Pick<Self<P4Principal>, "registry" | "get">,
	Interface: I,
): InterfaceHolder<I> {
	const kinds = self.registry(ThingKinds);
	const owners = self.registry(ThingInterfaces);
	const things = self.get(Things, {});
	// The registrations this holder reported a refusal for: each refusal is told once per holder and registration of
	// the kind (a kind's next registration, a reload of its plugin, is told again); `self` names no plugin to key on.
	const reported = new WeakSet<RegisteredKind>();
	return async ({ workspace, thing }, ctx) => {
		const caller = ctx.principal === undefined ? SERVER : callerOfPrincipal(ctx.principal);
		const answer = await things.answerOf({ workspace, thing, callerKey: callerKeyOf(caller) }, ctx);
		// No answer: the same denial as the kind's own admission (an unseen thing and an absent one alike), but for the
		// server, which sees every thing: a thing whose kind no plugin registers now is its kind's absence to tell.
		const kind = answer?.kind ?? (caller.kind === "server" ? await storedKind(thing, ctx) : undefined);
		if (kind === undefined) throw forbidden("things: nothing given here", { message: messages.message("notGiven") });
		const item = kinds.value.get(kind);
		const chosen = selectBinding(Interface.identity, kind, item, owners.value.get(Interface.name));
		if (chosen.kind === "refused") {
			// A kind not installed has no registration to key "once" on: `uninstalled` isn't reported (its things show
			// unavailable where they are listed).
			if (item !== undefined && !reported.has(item.value)) {
				reported.add(item.value);
				reportError(`things: holding a thing as ${Interface.name} v${Interface.version}`, chosen.error, ctx);
			}
			throw chosen.error;
		}
		// The selected version's contract is any kind's (`Contract`), whose params TypeScript can't see: every kind's are
		// `{ workspace, thing }`. The reference is typed by the interface (its members are the kind's too).
		return (await ctx.get(chosen.binding.contract, { workspace, thing } as never)) as unknown as InterfaceRef<I>;
	};
}

/** The kind the store records for `thing` (`undefined`: no such thing). */
async function storedKind(thing: ThingId, ctx: Ctx<P4Principal>): Promise<KindName | undefined> {
	const store = await ctx.get(ThingsStore, {});
	return (await store.things.one.page({ thing }, 1, ctx)).items[0]?.kind;
}
