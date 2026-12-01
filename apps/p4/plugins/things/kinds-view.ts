// Every registered kind's data for workers and pages (target §3, "Live kind data"): `ThingKindsView`, one object for
// anyone connected, following the server's `ThingKinds` registry (each kind as its own plugin registered it), its
// ticks and labels read from the registered contract (`ticksOf`), never from a copy; and a family's installed members
// as the server decides them (target §7: workers and pages follow the server). Plain data: no code, no schema.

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
	type TableItem,
	ticksOf,
	union,
} from "@earendil-works/p4/v1";
import { TickFor } from "./contract.ts";
import { type FamilyMemberEntry, memberFingerprint, rowData } from "./family.ts";
import { type KindInfo, tickFor } from "./kind.ts";

/** A message as data (Chord's `MessageSchema`, which `/v1` does not export). */
const MessageValue = obj({ namespace: str(), key: str(), params: arr(union([str(), num(), bool(), nul()])) });

/** Default ticks as data: per party, the tick names (see `DefaultTicks`). */
const DefaultTicksValue = obj({ everyone: opt(arr(str())), agents: opt(arr(str())), guests: opt(arr(str())) });

/**
 * A family's installed member as the server decides it: its plugin (the winner), declaration (version and
 * fingerprint), makers, own default ticks.
 */
export const MemberView = obj({
	familyMember: str(),
	plugin: str(),
	version: num(),
	fingerprint: str(),
	makers: union([lit("anyone"), lit("people"), lit("plugin")]),
	defaultTicks: opt(DefaultTicksValue),
});

/** A family's installed member as workers and pages read it (see `MemberView`). */
export type MemberView = Static<typeof MemberView>;

/** A kind's data as workers and pages read it: what the Who may table, the add dialog and harness parts need. */
export const KindView = obj({
	name: str(),
	/** The plugin that registered it (its package name). */
	plugin: str(),
	/** Its contract's version. */
	version: num(),
	ticks: arr(obj({ name: str(), label: MessageValue, for: TickFor, gives: arr(str()) })),
	defaultTicks: DefaultTicksValue,
	makers: union([lit("anyone"), lit("people"), lit("plugin")]),
	workspaces: union([lit("one"), lit("many")]),
	stacking: union([lit("all"), lit("nearest")]),
	family: union([lit("one"), lit("many")]),
	/** A family's installed members (none for a `defineThing` kind: its one member is the kind). */
	familyMembers: arr(MemberView),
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

/**
 * `info`, registered by `plugin`, as workers and pages read it, with its installed members `members` (the server's
 * table of the family): plain data, made once per registry change.
 */
export function kindView(
	info: KindInfo,
	plugin: string,
	members: ReadonlyMap<string, TableItem<FamilyMemberEntry>>,
): KindView {
	const { name, contract, defaultTicks, makers, workspaces, stacking, family } = info;
	// The registered kind's own lists (labels' params, gives, default ticks) handed on, not copied: values handed to
	// Chord are never changed (its rule); the schema's static type is mutable only because its builders write it.
	return {
		name,
		plugin,
		version: contract.version,
		ticks: ticksOf(contract).map((tick) => ({
			name: tick.name,
			// Every tick of a registered kind has a label (`checkKind`).
			label: tick.label!,
			// Each of the contract's ticks has its `for` (`forOf`).
			for: tickFor(info, tick.name)!,
			gives: tick.gives,
		})),
		defaultTicks,
		makers,
		workspaces,
		stacking,
		family,
		familyMembers: memberViews(members),
	} as KindView;
}

/** A family's installed members `members` (the server's table of the family) as JSON rows: what is followed of them. */
export function memberViews(members: ReadonlyMap<string, TableItem<FamilyMemberEntry>>): MemberView[] {
	// A member's declared default ticks handed on, not copied: the schema's static type is mutable only because its
	// builders write it.
	return [...members].map(([familyMember, { plugin, value }]) => ({
		familyMember,
		plugin,
		fingerprint: memberFingerprint(value.data),
		...rowData(value.data),
	})) as MemberView[];
}
