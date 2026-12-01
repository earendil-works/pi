// Choosing the version a holder through an interface binds (target §7, "Holding through the interface", step 4), the
// same on every host: among the versions a holder may bind (the server's: what it binds; the page's: what both it and
// the server know), the newest whose implemented interface identity is the requested one, the installed owner not
// declaring that version otherwise; else a `PluginError` naming the party to update (`uninstalled`,
// `interface_mismatch`, `interface_version`). Pure: the server's `thingAs` and the page's `useThingAs` call it.

import { type JsonValue, PluginError, type TableItem } from "@earendil-works/p4/v1";
import type { InterfaceEntry, ServedBinding } from "./contract.server.ts";
import { contradicts, type InterfaceIdentity } from "./interface.ts";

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
	kind: string,
	item: TableItem<{ readonly served: readonly B[] }> | undefined,
	owner: TableItem<Pick<InterfaceEntry, "versions">> | undefined,
): Selection<B> {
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
		return { kind: "bound", binding: served[at]! };
	}
	return noBinding(wants, kind, plugin, served);
}

/** Why no version `served` of `kind` (from `plugin`) fits `wants`: another copy of that version, or no such version. */
function noBinding<B extends Bindable>(
	wants: InterfaceIdentity,
	kind: string,
	plugin: string,
	served: readonly Bindable[],
): Selection<B> {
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
function refused<B extends Bindable>(
	code: string,
	message: string,
	details: { readonly [key: string]: JsonValue },
): Selection<B> {
	return { kind: "refused", error: new PluginError(code, `things: ${message}`, details) };
}
