// A thing held through an interface on the server (target §7): `thingAs(self, I)` in a factory (the kinds' and the
// interfaces' registries its declared dependencies) answers a holder; `await asI({ workspace, thing }, ctx)` holds the
// thing as `I` in call scope, a consumer naming only the interface. Each call: the kind from an authority, never the
// caller (the caller's answer for the thing; for the server, which sees every thing, the store's row when no plugin
// registers its kind, so that absence is told), its registration on the server, and the binding selected by identities:
// the newest version the server binds whose implemented interface identity is the requested one (name, version,
// fingerprint), its owner agreeing; then the real object at that version (`ctx.get` of its contract), admitted by the
// kind's own ticks, typed as the interface. No facade, no second admission. A refusal is a `PluginError` naming the
// party to update (`uninstalled`, `interface_version`, `interface_mismatch`); each holder reports one once per
// registration of the kind.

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
import { declaredIn, type InterfaceIdentity, type ThingInterface } from "./interface.ts";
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
 * Holds things as `Interface` from the factory of `self` (an object's: its registries declared dependencies): see the
 * file's head.
 */
export function thingAs<I extends ThingInterface>(
	self: Pick<Self<P4Principal>, "registry">,
	Interface: I,
): InterfaceHolder<I> {
	const kinds = self.registry(ThingKinds);
	const owners = self.registry(ThingInterfaces);
	// The registrations this holder reported a refusal for: a kind's next registration is told again.
	const reported = new WeakSet<RegisteredKind>();
	return async ({ workspace, thing }, ctx) => {
		const caller = ctx.principal === undefined ? SERVER : callerOfPrincipal(ctx.principal);
		const things = await ctx.get(Things, {});
		const answer = await things.answerOf({ workspace, thing, caller: callerKeyOf(caller) }, ctx);
		// No answer: the same denial as the kind's own admission (an unseen thing and an absent one alike), but for the
		// server, which sees every thing: a thing whose kind no plugin registers now is its kind's absence to tell.
		const kind = answer?.kind ?? (caller.kind === "server" ? await storedKind(thing, ctx) : undefined);
		if (kind === undefined) throw forbidden("things: nothing given here", { message: messages.message("notGiven") });
		const item = kinds.value.get(kind);
		const chosen = selectBinding(Interface.identity, kind, item, owners.value.get(Interface.name));
		if (chosen.kind === "refused") {
			// A kind not installed has no registration to report once for; its things show unavailable where listed.
			if (item !== undefined && !reported.has(item.value)) {
				reported.add(item.value);
				reportError(`things: holding a thing as ${Interface.name} v${Interface.version}`, chosen.error, ctx);
			}
			throw chosen.error;
		}
		// The real object at the selected version, typed by the interface (its members are the kind's too).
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
 * implemented exactly `wants`, where the owner, if installed, declares that version the same; else the refusal.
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
	const registered = item.value;
	const plugin = item.plugin;
	if (owner !== undefined && !declaredIn(wants, owner.value.versions)) {
		return refused(
			"interface_mismatch",
			`${wants.name} v${wants.version} of this code differs from its owner's (${owner.plugin}): update this code or the owner`,
			{ kind, interface: wants.name, version: wants.version, owner: owner.plugin },
		);
	}
	const implementing = registered.served.filter(({ implements: face }) => face?.name === wants.name);
	const fitting = implementing.filter(({ implements: face }) => face!.version === wants.version);
	const exact = fitting.filter(({ implements: face }) => face!.fingerprint === wants.fingerprint);
	const binding = exact.at(-1);
	if (binding !== undefined) {
		// Every served version is one of the kind's versions on this host: its contract handle.
		const version = registered.versions.find(({ contract }) => contract.version === binding.version)!;
		return { kind: "bound", binding, contract: version.contract };
	}
	if (fitting.length > 0) {
		return refused(
			"interface_mismatch",
			`${kind} implements another ${wants.name} v${wants.version} than this code: update the ${plugin} plugin or this code`,
			{ kind, interface: wants.name, version: wants.version, plugin },
		);
	}
	const has = [...new Set(implementing.map(({ implements: face }) => face!.version))];
	const newer = has.length > 0 && Math.max(...has) > wants.version;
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
