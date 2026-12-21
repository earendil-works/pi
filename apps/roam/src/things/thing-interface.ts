// An interface's owner on the server (`thingInterface`, target §7): one host-lifetime object per interface.
// It is named `<name>.kind` like the kinds' objects: Chord refuses a second serve of a name at load, so one plugin owns
// an interface and no kind and interface share a name. Kinds bundle their own copies of an interface, so the owner's
// history is what they are compared with: a kind whose implemented version the owner declares otherwise is reported
// (and isn't listed as implementing), and so is one implementing only an older version than the owner's newest.

import {
	type Context,
	contribute,
	type FacetHost,
	type KindName,
	type PiRoamPrincipal,
	reportError,
	type TableItem,
} from "@earendil-works/pi-roam/v1";
import { INTERFACE_MISMATCH, INTERFACE_VERSION } from "./binding.ts";
import { type InterfaceEntry, type RegisteredKind, ThingInterfaces, ThingKinds } from "./contract.server.ts";
import { pluginOfName } from "./contract.ts";
import { contradicts, historyOf, type ThingInterface } from "./interface.ts";
import { thingsPlugin } from "./plugin.ts";

/**
 * Registers `face`'s owner on `host`: its history in `ThingInterfaces`, from an object of its own (`<name>.kind`).
 * `restrict`: device policy may restrict the kinds implementing it (an admin's entry for the interface binds every one
 * of them, and a device policy that can't be read blocks them); else such an entry is reported, never applied.
 */
export function thingInterface(
	host: FacetHost<PiRoamPrincipal>,
	face: ThingInterface,
	options: { readonly restrict?: true } = {},
): void {
	const versions = historyOf(face).map(({ identity }) => identity);
	const restrict = options.restrict === true;
	contribute(host, `${face.name}.kind`, (self) =>
		self.contribute(ThingInterfaces, { name: face.name, versions, restrict }),
	);
}

/** A kind's registration at odds with its interface's owner (see `interfaceReports`): what to tell, and its parties. */
export type InterfaceReport = {
	readonly kind: RegisteredKind;
	readonly owner: InterfaceEntry;
	readonly message: string;
	/** Its code (the one a holder of the interface gets refused with), the kind and the version it implements. */
	readonly details: {
		readonly code: typeof INTERFACE_MISMATCH | typeof INTERFACE_VERSION;
		readonly kind: KindName;
		readonly version: number;
	};
};

/**
 * What the registrations of `kinds` and `owners` say needs telling, as the owner or a kind registers: per kind
 * implementing an installed interface, that its owner declares its implemented version otherwise, or that it
 * implements only an older version than the owner's newest.
 */
export function interfaceReports(
	kinds: ReadonlyMap<KindName, TableItem<RegisteredKind>>,
	owners: ReadonlyMap<KindName, TableItem<InterfaceEntry>>,
): InterfaceReport[] {
	const reports: InterfaceReport[] = [];
	for (const [name, { value: kind, plugin }] of kinds) {
		const face = kind.interface;
		const owner = face === undefined ? undefined : owners.get(face.name);
		if (face === undefined || owner === undefined) continue;
		const newest = owner.value.versions.at(-1)!;
		if (contradicts(face.identity, owner.value.versions)) {
			const message =
				`things: ${name} (${plugin}) implements a ${face.name} v${face.version} its owner (${owner.plugin}) ` +
				"declares otherwise: not listed as implementing it";
			reports.push({
				kind,
				owner: owner.value,
				message,
				details: { code: INTERFACE_MISMATCH, kind: name, version: face.version },
			});
		} else if (face.version < newest.version) {
			const message =
				`things: ${name} (${plugin}) implements ${face.name} v${face.version}; ` +
				`v${newest.version} consumers can't use it: update the ${pluginOfName(name)} plugin`;
			reports.push({
				kind,
				owner: owner.value,
				message,
				details: { code: INTERFACE_VERSION, kind: name, version: face.version },
			});
		}
	}
	return reports;
}

/**
 * Tells, from a host-lifetime object of the things layer, each of `interfaceReports` once per pair of registrations.
 */
export function serveInterfaceReports(host: FacetHost<PiRoamPrincipal>): void {
	contribute(host, thingsPlugin.id("interface-reports"), (self) => {
		const kinds = self.registry(ThingKinds);
		const owners = self.registry(ThingInterfaces);
		// Keyed by both registrations: a re-registration of either is told again; a gone one's entries go with it.
		const told = new WeakMap<RegisteredKind, WeakSet<InterfaceEntry>>();
		const tell = (_call: unknown, ctx: Context) => {
			for (const { kind, owner, message, details } of interfaceReports(kinds.value, owners.value)) {
				const seen = told.get(kind) ?? new WeakSet<InterfaceEntry>();
				if (seen.has(owner)) continue;
				seen.add(owner);
				told.set(kind, seen);
				reportError(message, details, ctx);
			}
		};
		self.on(kinds, tell);
		self.on(owners, tell);
	});
}
