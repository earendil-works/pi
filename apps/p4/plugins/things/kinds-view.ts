// Every registered kind's and workspace kind's data for workers and pages (target §3, "Live kind data"):
// `ThingKindsView`, one object for anyone connected, following the server's `ThingKinds` and `WorkspaceKinds`
// registries (each kind as its own plugin registered it), a kind's ticks and labels read from the registered contract
// (`ticksOf`), never from a copy, with the interface it implements. Plain data: no code, no schema.

import {
	arr,
	bool,
	KindName,
	lit,
	map,
	nul,
	num,
	obj,
	opt,
	PluginName,
	PluginPath,
	Server,
	type Static,
	str,
	ticksOf,
	union,
} from "@earendil-works/p4/v1";
import type { RegisteredKind } from "./contract.server.ts";
import { pluginOfName, TickFor } from "./contract.ts";
import { implementedName, type OwnerHistories } from "./interface.ts";
import { tickFor } from "./kind.ts";
import { thingsPlugin } from "./plugin.ts";
import { Reach, Rung } from "./rungs.ts";
import type { WorkspaceKindInfo } from "./workspace.ts";

/** A message as data (Chord's `MessageSchema`, which `/v1` does not export). */
export const MessageValue = obj({ namespace: str(), key: str(), params: arr(union([str(), num(), bool(), nul()])) });

/** Default ticks as data: per party, the tick names (see `DefaultTicks`). */
const DefaultTicksValue = obj({ everyone: opt(arr(str())), agents: opt(arr(str())), guests: opt(arr(str())) });

/** Who makes things of a kind (see `Makers`). */
const MakersValue = union([lit("anyone"), lit("people"), lit("plugin")]);

/** Who may make one, as data (see `Make`; `null`: only its plugin). */
const MakeValue = union([obj({ atLeast: Rung, for: TickFor }), nul()]);

/** An interface version's identity as data (see `InterfaceIdentity`). */
const IdentityValue = obj({ name: KindName, version: num(), fingerprint: str() });

/** A version the server binds as data (see `BindingIdentity`). */
const BindingValue = obj({ version: num(), fingerprint: str(), implements: opt(IdentityValue) });

/** A kind's data as workers and pages read it: what the Who may table, the add dialog and harness parts need. */
export const KindView = obj({
	name: KindName,
	/** The plugin that declared it (its name's part before the short name, `pluginOfName`). */
	plugin: PluginName,
	/** Its contract's version. */
	version: num(),
	/** Each tick with its label, whom it is for, its reach (the lowest rung, the plugin roles) and what it gives. */
	ticks: arr(obj({ name: str(), label: MessageValue, for: TickFor, atLeast: Reach, gives: arr(str()) })),
	defaultTicks: DefaultTicksValue,
	makers: MakersValue,
	make: MakeValue,
	linkable: bool(),
	override: bool(),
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
	makers: MakersValue,
	make: MakeValue,
	madeIn: opt(arr(KindName)),
	defaultTicks: DefaultTicksValue,
	showsPeople: bool(),
	showsThings: bool(),
});

/** A workspace kind's data as workers and pages read it (see `WorkspaceKindView`). */
export type WorkspaceKindView = Static<typeof WorkspaceKindView>;

/**
 * Every registered kind's and workspace kind's data, by name, for workers and pages: plain data, for anyone connected.
 */
export const ThingKindsView = thingsPlugin.remote("kinds", {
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
 * `info` as workers and pages read it, with the interfaces' owners `owners` installed now: plain data, made once per
 * registry change.
 */
export function kindView(info: RegisteredKind, owners: OwnerHistories): KindView {
	const { name, contract, defaultTicks, makers, make, linkable, override } = info;
	// The registered kind's own lists (labels' params, gives, default ticks) handed on, not copied: values handed to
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
		defaultTicks,
		makers,
		make: make ?? null,
		linkable,
		override,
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
	// The declared default ticks handed on, not copied (see `kindView`).
	return {
		name: info.name,
		plugin: pluginOfName(info.name),
		leaf: info.leaf,
		agent: info.agent === true,
		makers: info.makers,
		make: info.make ?? null,
		...(info.madeIn === undefined ? {} : { madeIn: info.madeIn }),
		defaultTicks: info.defaultTicks ?? {},
		showsPeople: info.showsPeople ?? true,
		showsThings: info.showsThings ?? true,
	} as WorkspaceKindView;
}
