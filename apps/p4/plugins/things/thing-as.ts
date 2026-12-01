// A thing held through an interface on the server (target §7): `thingAs(self, I)` in an object factory (the kinds' and
// the interfaces' registries and `Things` its declared dependencies) answers a holder; `await asI({ workspace, thing },
// ctx)` holds the thing as `I` in call scope, a consumer naming only the interface. Each call: the kind from an
// authority, never the caller (the caller's answer for the thing; for the server, which sees every thing, the store's
// row when no plugin registers its kind, so that absence is told), its registration on the server, and the binding
// selected by identities: the newest version the server binds whose implemented interface identity is the requested one
// (name, version, fingerprint), the installed owner not declaring that version otherwise; then the real object at that
// version (`ctx.get` of its contract), admitted by the kind's own ticks, typed as the interface. No facade, no second
// admission. A refusal is a `PluginError` naming the party to update: `uninstalled`, `interface_version` (no served
// version implements the requested one), `interface_mismatch` (the same version with another identity). A holder
// reports `interface_version` and `interface_mismatch` once per registration of the kind; `uninstalled` isn't reported.

import {
	type Contract,
	type Ctx,
	forbidden,
	type JsonValue,
	type P4Principal,
	PluginError,
	reportError,
	type Self,
	type TableItem,
} from "@earendil-works/p4/v1";
import { callerOfPrincipal, SERVER } from "./callers.ts";
import {
	type BindingIdentity,
	type InterfaceEntry,
	type RegisteredKind,
	ThingInterfaces,
	ThingKinds,
	Things,
	ThingsStore,
} from "./contract.server.ts";
import { callerKeyOf } from "./contract.ts";
import { contradicts, type InterfaceIdentity, type ThingInterface } from "./interface.ts";
import type { InterfaceRef } from "./interface-ref.ts";
import { messages } from "./messages.ts";

/** A thing held as interface `I` in call scope: where it is held, and the call's context (whose caller holds it). */
export type InterfaceHolder<I extends ThingInterface> = (
	params: { readonly workspace: string; readonly thing: string },
	ctx: Ctx<P4Principal>,
) => Promise<InterfaceRef<I>>;

/** The binding a holder through an interface takes, or why none fits (see `selectBinding`). */
export type Selection =
	| { readonly kind: "bound"; readonly binding: BindingIdentity; readonly contract: Contract }
	| { readonly kind: "refused"; readonly error: PluginError };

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
		const answer = await things.answerOf({ workspace, thing, caller: callerKeyOf(caller) }, ctx);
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
		return (await ctx.get(chosen.contract, { workspace, thing } as never)) as unknown as InterfaceRef<I>;
	};
}

/** The kind the store records for `thing` (`undefined`: no such thing). */
async function storedKind(thing: string, ctx: Ctx<P4Principal>): Promise<string | undefined> {
	const store = await ctx.get(ThingsStore, {});
	return (await store.things.one.page({ thing }, 1, ctx)).items[0]?.kind;
}

/**
 * The binding of kind `kind` (its server registration `item`; none: not installed) for a holder of interface identity
 * `wants`, the interface's owner registration `owner` (none: not installed): the newest version the server binds that
 * implemented exactly `wants`, where the installed owner doesn't declare that version otherwise; else the refusal.
 */
export function selectBinding(
	wants: InterfaceIdentity,
	kind: string,
	item: TableItem<RegisteredKind> | undefined,
	owner: TableItem<InterfaceEntry> | undefined,
): Selection {
	if (item === undefined) {
		return refused("uninstalled", `${kind} is not installed on this server: install its plugin`, { kind });
	}
	const { value: registered, plugin } = item;
	if (owner !== undefined && contradicts(wants, owner.value.versions)) {
		return refused(
			"interface_mismatch",
			`${wants.name} v${wants.version} of this code differs from its owner's (${owner.plugin}): ` +
				"update this code or the owner",
			{ kind, interface: wants.name, version: wants.version, owner: owner.plugin },
		);
	}
	// Newest first, to the first exact match: a hold of the current version reads one entry.
	const served = registered.served;
	for (let at = served.length - 1; at >= 0; at--) {
		const face = served[at]!.implements;
		if (face?.name !== wants.name || face.version !== wants.version || face.fingerprint !== wants.fingerprint)
			continue;
		// A kind's versions are 1, 2, ... in its chain's order (`Kind.evolve`): version v's handle is at v - 1.
		return { kind: "bound", binding: served[at]!, contract: registered.versions[served[at]!.version - 1]!.contract };
	}
	return noBinding(wants, kind, plugin, served);
}

/** Why no version `served` of `kind` (from `plugin`) fits `wants`: another copy of that version, or no such version. */
function noBinding(
	wants: InterfaceIdentity,
	kind: string,
	plugin: string,
	served: readonly BindingIdentity[],
): Selection {
	const has = [
		...new Set(served.flatMap(({ implements: face }) => (face?.name === wants.name ? [face.version] : []))),
	];
	if (has.includes(wants.version)) {
		return refused(
			"interface_mismatch",
			`${kind} implements another ${wants.name} v${wants.version} than this code: ` +
				`update the ${plugin} plugin or this code`,
			{ kind, interface: wants.name, version: wants.version, plugin },
		);
	}
	const newer = has.some((version) => version > wants.version);
	return refused(
		"interface_version",
		`${kind} implements ${wants.name} ${has.length === 0 ? "in no version" : `v${has.join(", v")}`} on this server; ` +
			`this code needs v${wants.version}: ${newer ? "update this code" : `update the ${plugin} plugin`}`,
		{ kind, has, wants: wants.version, plugin },
	);
}

/** A refusal (see `Selection`). */
function refused(code: string, message: string, details: { readonly [key: string]: JsonValue }): Selection {
	return { kind: "refused", error: new PluginError(code, `things: ${message}`, details) };
}
