// Every registered kind's and workspace kind's data for workers and pages (`ThingKindsView`, target §3).
// A kind's ticks and labels are read from the registered contract, never from a copy. Plain data: no code, no schema.

import {
	arr,
	bool,
	evolve,
	KindName,
	map,
	nul,
	num,
	obj,
	oneOf,
	opt,
	PluginName,
	PluginPath,
	Server,
	type Static,
	str,
	ticksOf,
	union,
} from "@earendil-works/p4/v1";
// The config layers straight from their file: `/v1` re-exports this module, a value read at load needs its source.
import { ConfigLayer } from "../api/v1/shared/config-layer.ts";
import type { RegisteredKind } from "./contract.server.ts";
import { pluginOfName, TickFor } from "./contract.ts";
import { implementedName, type OwnerHistories } from "./interface.ts";
import { tickFor } from "./kind.ts";
import { thingsPlugin } from "./plugin.ts";
import { PartyRungs, Reach, RoleValue } from "./rungs.ts";
import type { WorkspaceKindInfo } from "./workspace.ts";

/** A message as data (Chord's `MessageSchema`, which `/v1` does not export). */
export const MessageValue = obj({ namespace: str(), key: str(), params: arr(union([str(), num(), bool(), nul()])) });

/** Who may make one, as data (see `Make`; `null`: only its plugin). */
const MakeValue = union([obj({ atLeast: PartyRungs, for: TickFor }), nul()]);

/** An interface version's identity as data (see `InterfaceIdentity`). */
const IdentityValue = obj({ name: KindName, version: num(), fingerprint: str() });

/** A version the server binds as data (see `BindingIdentity`). */
const BindingValue = obj({ version: num(), fingerprint: str(), implements: opt(IdentityValue) });

/** A kind's data as workers and pages read it: what Share's preview, "+ New" and harness parts need. */
export const KindView = obj({
	name: KindName,
	/** The plugin that declared it (its name's part before the short name, `pluginOfName`). */
	plugin: PluginName,
	/** Its contract's version. */
	version: num(),
	/** Each tick with its label, whom it is for, its reach (the lowest rung, the plugin roles) and what it gives. */
	ticks: arr(obj({ name: str(), label: MessageValue, for: TickFor, atLeast: Reach, gives: arr(str()) })),
	make: MakeValue,
	/** The plugin roles its ticks name, with their labels: what Share's "More roles" shows. */
	roles: arr(RoleValue),
	/** Whether a nearer one overrides those above, one per place (otherwise the kind adds up, any number per place). */
	override: bool(),
	/** Whether its things only shape workspaces made below their place (none lives where workspaces aren't held). */
	appliesOnlyBelow: bool(),
	/**
	 * The interface it implements (`""`: none, and for a kind whose implemented version its installed owner declares
	 * otherwise: it isn't listed as implementing).
	 */
	implements: KindName,
	/** The versions the server binds (its current one, each older one it serves): what holders select from. */
	served: arr(BindingValue),
});

/** A kind's data as workers and pages read it (see `KindView`). */
export type KindView = Static<typeof KindView>;

/** A workspace kind's data as workers and pages read it: what the add dialog needs. */
export const WorkspaceKindView = obj({
	name: KindName,
	/** The plugin that declared it (its name's part before the short name, `pluginOfName`). */
	plugin: PluginName,
	leaf: bool(),
	agent: bool(),
	make: MakeValue,
	showsThings: bool(),
});

/** A workspace kind's data as workers and pages read it (see `WorkspaceKindView`). */
export type WorkspaceKindView = Static<typeof WorkspaceKindView>;

/** Why the installed device policy refuses making a kind, and the layer that does (`makes.ts` `PolicyRefusal`). */
export const PolicyRefusalView = obj({
	key: oneOf("policyInvalid", "policyNoMake", "policyNotListed", "policyLocked"),
	by: ConfigLayer,
});

/**
 * Every registered kind's and workspace kind's data, by name, for workers and pages: plain data, for anyone connected
 * (version 1).
 */
const ThingKindsViewV1 = thingsPlugin.remote("kinds", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	state: {
		kinds: map(KindView),
		workspaceKinds: map(WorkspaceKindView),
		/**
		 * Each installed interface's owner: Chord's name of the plugin that registered it (what its heading's
		 * contribution is told apart by) and the identity of every version of its history.
		 */
		interfaces: map(obj({ plugin: PluginPath, versions: arr(IdentityValue) })),
	},
});

/**
 * Every registered kind's and workspace kind's data (version 2): version 1's, and the kinds the installed device
 * policy refuses to make, by name, each with why and by which layer (`policies`, target §4 "Policy"): apart from
 * `kinds`, so a policy change leaves every kind's data as it is.
 */
export const ThingKindsView = evolve(ThingKindsViewV1, (e) => e.addState("policies", map(PolicyRefusalView)));

/**
 * `info` as workers and pages read it, with the interfaces' owners `owners` installed now: plain data, made once per
 * registry change.
 */
export function kindView(info: RegisteredKind, owners: OwnerHistories): KindView {
	const { name, contract, make, override, appliesOnlyBelow } = info;
	// The registered kind's own lists (labels' params, gives) handed on, not copied: values handed to
	// Chord are never changed (its rule); the schema's static type is mutable only because its builders write it.
	return {
		name,
		plugin: pluginOfName(name),
		version: contract.version,
		ticks: ticksOf(contract).map((tick) => ({
			name: tick.name,
			// Every tick of a registered kind has a label (`checkKind`).
			label: tick.label!,
			// Each of the contract's ticks has its `for` (`forOf`).
			for: tickFor(info, tick.name)!,
			// Each of the contract's ticks has its reach (`atLeast` in `defineThing`).
			atLeast: info.atLeast[tick.name]!,
			gives: tick.gives,
		})),
		make: make ?? null,
		roles: info.roles,
		override,
		appliesOnlyBelow,
		implements: implementedName(info.interface, owners),
		// The identities only: the handles stay on the server.
		served: info.served.map(({ version, fingerprint, implements: face }) => ({
			version,
			fingerprint,
			implements: face,
		})),
	} as KindView;
}

/** Workspace kind `info` as workers and pages read it: plain data. */
export function workspaceKindView(info: WorkspaceKindInfo): WorkspaceKindView {
	return {
		name: info.name,
		plugin: pluginOfName(info.name),
		leaf: info.leaf,
		agent: info.agent === true,
		make: info.make ?? null,
		showsThings: info.showsThings ?? true,
	};
}
