// Every registered kind's data for workers and pages (target §3, "Live kind data"): `ThingKindsView`, one object for
// anyone connected, following the server's `ThingKinds` registry (each kind as its own plugin registered it), its
// ticks and labels read from the registered contract (`ticksOf`), never from a copy. Plain data: no code, no schema.

import {
	arr,
	bool,
	lit,
	map,
	nul,
	num,
	obj,
	opt,
	remote,
	Server,
	type Static,
	str,
	ticksOf,
	union,
} from "@earendil-works/p4/v1";
import { type KindInfo, TickFor, tickFor } from "./kind.ts";

/** A message as data (Chord's `MessageSchema`, which `/v1` does not export). */
const MessageValue = obj({ namespace: str(), key: str(), params: arr(union([str(), num(), bool(), nul()])) });

/** A kind's data as workers and pages read it: what the Who may table, the add dialog and harness parts need. */
export const KindView = obj({
	name: str(),
	/** The plugin that registered it (its package name). */
	plugin: str(),
	/** Its contract's version. */
	version: num(),
	ticks: arr(obj({ name: str(), label: MessageValue, for: TickFor, gives: arr(str()) })),
	defaultGrants: obj({ everyone: opt(arr(str())), agents: opt(arr(str())), guests: opt(arr(str())) }),
	makers: union([lit("anyone"), lit("people"), lit("plugin")]),
	workspaces: union([lit("one"), lit("many")]),
	stacking: union([lit("all"), lit("nearest")]),
	family: union([lit("one"), lit("many")]),
});

/** A kind's data as workers and pages read it (see `KindView`). */
export type KindView = Static<typeof KindView>;

/** Every registered kind's data, by name, for workers and pages: plain data, for anyone connected. */
export const ThingKindsView = remote("things.kinds", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	state: { kinds: map(KindView) },
});

/** `info`, registered by `plugin`, as workers and pages read it: plain data, copied once per registry change. */
export function kindView(info: KindInfo, plugin: string): KindView {
	const { name, contract, defaultGrants, makers, workspaces, stacking, family } = info;
	return {
		name,
		plugin,
		version: contract.version,
		ticks: ticksOf(contract).map((tick) => ({
			name: tick.name,
			// Every tick of a registered kind has a label (`checkKind`).
			label: { ...tick.label!, params: [...tick.label!.params] },
			// Each of the contract's ticks has its `for` (`forOf`).
			for: tickFor(info, tick.name)!,
			gives: [...tick.gives],
		})),
		defaultGrants: {
			...(defaultGrants.everyone === undefined ? {} : { everyone: [...defaultGrants.everyone] }),
			...(defaultGrants.agents === undefined ? {} : { agents: [...defaultGrants.agents] }),
			...(defaultGrants.guests === undefined ? {} : { guests: [...defaultGrants.guests] }),
		},
		makers,
		workspaces,
		stacking,
		family,
	};
}
