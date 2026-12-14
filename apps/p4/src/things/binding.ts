// Choosing the version a holder through an interface binds (target §7, "Holding through the interface", step 4), the
// same on every host: among the versions a holder may bind (the server's: what it binds; the page's: what both it and
// the server know), the newest whose implemented interface identity is the requested one, the installed owner not
// declaring that version otherwise; else a `PluginError` naming the party to update (`UNINSTALLED`,
// `INTERFACE_MISMATCH`, `INTERFACE_VERSION`). Pure: the server's `thingAs` calls it on what it binds, a page's holder
// through `pageBinding` (the sessions plugin's holdings, `plugins/sessions/holding.ts`), on what the server advertises
// (`ThingKindsView`) and this page's version chain of the kind, which adds `NOT_ON_THIS_HOST` (the page lacks the
// kind's page facet, or has another build of it).

import {
	type JsonValue,
	type KindName,
	PluginError,
	type PluginName,
	type PluginPath,
	type TableItem,
} from "@earendil-works/p4/v1";
import type { InterfaceEntry, ServedBinding } from "./contract.server.ts";
import { pluginOfName } from "./contract.ts";
import { contradicts, type InterfaceIdentity } from "./interface.ts";
import type { KindVersion } from "./kind.ts";
import type { KindView } from "./kinds-view.ts";
import { thingsPlugin } from "./plugin.ts";

/**
 * A holder's refusal: the kind's registration isn't on its host (the page lacks the kind's web facet, or its build).
 */
export const NOT_ON_THIS_HOST = thingsPlugin.id("not-on-this-host");

/** A holder's refusal: the kind isn't installed on the server. */
export const UNINSTALLED = thingsPlugin.id("uninstalled");

/** A holder's refusal: no served version implements the interface version it asks for. */
export const INTERFACE_VERSION = thingsPlugin.id("interface-version");

/** A holder's refusal: a served version implements that interface version with another identity (another copy). */
export const INTERFACE_MISMATCH = thingsPlugin.id("interface-mismatch");

/** A version a holder may bind, as every host names it: its number, its contract's fingerprint, what it implemented. */
export type Bindable = {
	readonly version: number;
	readonly fingerprint: string;
	readonly implements?: InterfaceIdentity | undefined;
};

/** The binding a holder through an interface takes, or why none fits (see `selectBinding`). */
export type Selection<B extends Bindable = ServedBinding> =
	| { readonly kind: "bound"; readonly binding: B }
	| { readonly kind: "refused"; readonly error: PluginError };

/**
 * The binding of kind `kind` (its registration `item` with the versions a holder may bind, `served`; none: not
 * installed) for a holder of interface identity `wants`, the interface's owner registration `owner` (none: not
 * installed): the newest of `served` that implemented exactly `wants`, where the installed owner doesn't declare that
 * version otherwise; else the refusal. The server passes what it binds; the page the versions both it and the server
 * know.
 */
export function selectBinding<B extends Bindable>(
	wants: InterfaceIdentity,
	kind: KindName,
	item: TableItem<{ readonly served: readonly B[] }> | undefined,
	owner: TableItem<Pick<InterfaceEntry, "versions">> | undefined,
): Selection<B> {
	if (item === undefined) {
		return refused(UNINSTALLED, `${kind} is not installed on this server: install its plugin`, { kind });
	}
	// Refusals name plugins as they declare themselves (from the kind's and the interface's names), on the server and
	// the page alike: the registry rows' plugins are Chord's names of folders.
	const registered = item.value;
	if (owner !== undefined && contradicts(wants, owner.value.versions)) {
		const declarer = pluginOfName(wants.name);
		return refused(
			INTERFACE_MISMATCH,
			`${wants.name} v${wants.version} of this code differs from its owner's (${declarer}): ` +
				"update this code or the owner",
			{ kind, interface: wants.name, version: wants.version, owner: declarer },
		);
	}
	// Newest first, to the first exact match: a hold of the current version reads one entry.
	const served = registered.served;
	for (let at = served.length - 1; at >= 0; at--) {
		const face = served[at]!.implements;
		if (face?.name !== wants.name || face.version !== wants.version || face.fingerprint !== wants.fingerprint)
			continue;
		return { kind: "bound", binding: served[at]! };
	}
	return noBinding(wants, kind, pluginOfName(kind), served);
}

/** What the server advertises for binding (`ThingKindsView`): every kind's data, and every interface's owner. */
export type Advertised = {
	readonly kinds: ReadonlyMap<KindName, KindView>;
	readonly interfaces: Readonly<
		Record<string, { readonly plugin: PluginPath; readonly versions: readonly InterfaceIdentity[] }>
	>;
};

/** The kinds view's record (`ThingKindsView.kinds`) as `Advertised` holds it: by kind name, the record's keys. */
export function advertisedKinds(kinds: Readonly<Record<string, KindView>>): ReadonlyMap<KindName, KindView> {
	return new Map(Object.entries(kinds) as [KindName, KindView][]);
}

/** A version the page may bind: one the server binds and this page knows, with this page's contract handle. */
export type PageBinding = Bindable & { readonly contract: KindVersion["contract"] };

/**
 * The page's binding of kind `kind` for a holder of interface identity `wants`, with this page's version chain of the
 * kind `chain` (none: its page facet isn't loaded) and the server's advertisement `advertised`: what the server would
 * bind decides first (its refusals name the party to update); then the newest version both the server binds and this
 * page knows (`selectBinding`), else `NOT_ON_THIS_HOST`.
 */
export function pageBinding(
	wants: InterfaceIdentity,
	kind: KindName,
	chain: readonly KindVersion[] | undefined,
	advertised: Advertised,
): Selection<PageBinding> {
	const served = advertised.kinds.get(kind);
	const owned = advertised.interfaces[wants.name];
	const owner = owned === undefined ? undefined : { value: { versions: owned.versions }, plugin: owned.plugin };
	if (served === undefined) return selectBinding(wants, kind, undefined, owner);
	const onServer = selectBinding(wants, kind, registration(served, served.served), owner);
	if (onServer.kind === "refused") return onServer;
	if (chain === undefined) return notOnThisPage(kind, served.plugin, "its page facet isn't loaded");
	const chosen = selectBinding(wants, kind, registration(served, shared(served, chain)), owner);
	// The server binds a fitting version this page doesn't know: this page has another build of the kind.
	return chosen.kind === "bound" ? chosen : notOnThisPage(kind, served.plugin, "this page has another build of it");
}

/** The versions `served` binds that `chain` (this page's) knows too, each with this page's contract handle. */
function shared(served: KindView, chain: readonly KindVersion[]): readonly PageBinding[] {
	return served.served.flatMap((binding) => {
		const known = chain.find(
			({ contract }) => contract.version === binding.version && contract.fingerprint === binding.fingerprint,
		);
		return known === undefined ? [] : [{ ...binding, contract: known.contract }];
	});
}

/** `served` as `selectBinding` takes a registration: its plugin and the versions it may bind. */
function registration<B extends Bindable>(served: KindView, bindings: readonly B[]) {
	return { value: { served: bindings }, plugin: served.plugin };
}

/** The refusal of a kind whose registration this page lacks (its plugin's page facet, or the same build of it). */
function notOnThisPage(kind: KindName, plugin: PluginName, why: string): Selection<PageBinding> {
	return refused(
		NOT_ON_THIS_HOST,
		`${kind} isn't on this page (${why}): reload the page or check the ${plugin} plugin's web facet`,
		{ kind, plugin },
	);
}

/** Why no version `served` of `kind` (from `plugin`) fits `wants`: another copy of that version, or no such version. */
function noBinding<B extends Bindable>(
	wants: InterfaceIdentity,
	kind: KindName,
	plugin: string,
	served: readonly Bindable[],
): Selection<B> {
	const has = [
		...new Set(served.flatMap(({ implements: face }) => (face?.name === wants.name ? [face.version] : []))),
	];
	if (has.includes(wants.version)) {
		return refused(
			INTERFACE_MISMATCH,
			`${kind} implements another ${wants.name} v${wants.version} than this code: ` +
				`update the ${plugin} plugin or this code`,
			{ kind, interface: wants.name, version: wants.version, plugin },
		);
	}
	const newer = has.some((version) => version > wants.version);
	return refused(
		INTERFACE_VERSION,
		`${kind} implements ${wants.name} ${has.length === 0 ? "in no version" : `v${has.join(", v")}`} on this server; ` +
			`this code needs v${wants.version}: ${newer ? "update this code" : `update the ${plugin} plugin`}`,
		{ kind, has, wants: wants.version, plugin },
	);
}

/** A refusal (see `Selection`). */
function refused<B extends Bindable>(
	code: string,
	message: string,
	details: { readonly [key: string]: JsonValue },
): Selection<B> {
	return { kind: "refused", error: new PluginError(code, `things: ${message}`, details) };
}
