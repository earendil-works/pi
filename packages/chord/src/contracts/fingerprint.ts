// Fingerprints: the normal form of a contract version and its portable 64-bit hash. Not a security boundary.

import type { JsonValue } from "../json.ts";
import type { Kind, MembersData, VersionData } from "./contract.ts";
import type { Change } from "./history.ts";
import type { ParamsData } from "./params.ts";

/**
 * Version of the normal form; changing the normal form changes it and is a link-protocol change. It stays 2 although
 * a remote contract's node changed in slice 15 (members, grantable ones and flags instead of variants): documents'
 * stored fingerprints carry it, and a remote node of another shape changes the remote fingerprints by itself.
 */
export const NORMAL_FORM_VERSION = 2;

/** Which members of a version carry a mark: grantable ones (a remote contract's), followed state members. */
export type Marks = { readonly grantable: ReadonlySet<string>; readonly followed: ReadonlySet<string> };

/**
 * Materializes a version with its fingerprint: `hash64` of `JSON.stringify({ normalFormVersion, value })` over the
 * normal form `{ kind: "local", params, members }` or `{ kind: "remote", params, members, grantable, flags }` (the
 * grantable members and the flag names sorted; a flag's label is not in it; a followed state member's node says so).
 */
export function materialize(
	kind: Kind,
	params: ParamsData,
	version: number,
	members: MembersData,
	{ grantable, followed }: Marks,
	flags: readonly string[],
	changes: readonly Change[],
): VersionData {
	const grantableNames = [...grantable].sort();
	const flagNames = [...flags].sort();
	const normal: JsonValue =
		kind === "local"
			? { kind, params: params.normal, members: membersNormal(members, followed) }
			: {
					kind,
					params: params.normal,
					members: membersNormal(members, followed),
					grantable: grantableNames,
					flags: flagNames,
				};
	const grants = [...grantableNames, ...flagNames].sort();
	return { version, fingerprint: fingerprintOf(normal), members, grantable, followed, grants, changes };
}

/** `hash64` of `JSON.stringify({ normalFormVersion, value: normal })`: the fingerprint of a normal form. */
export function fingerprintOf(normal: JsonValue): string {
	return hash64(JSON.stringify({ normalFormVersion: NORMAL_FORM_VERSION, value: normal }));
}

/**
 * Members as a sorted dictionary of `{ state }` (`{ state, followed: true }` for a followed one, ERNDL-1242),
 * `{ args, result }`, `{ keyed }` (`{ keyed, key }` keyed by a host kind) or `{ event }` (slice 6a §12, decision
 * "Events: fire-and-forget members": a node of its own per kind, so contracts without keyed or event members keep
 * their fingerprints and `NORMAL_FORM_VERSION` stays; so do contracts without followed members).
 */
function membersNormal(
	{ state, methods, keyed, events, queries }: MembersData,
	followed: ReadonlySet<string>,
): JsonValue {
	return sortedDict([
		// A `queries` member's node is its own (slice 14): contracts without one keep their fingerprints.
		...[...queries].map(([member, { item, args }]) => {
			const named = sortedDict([...args].map(([query, schema]) => [query, schema.normal] as const));
			return [member, { queries: item.normal, args: named }] as const;
		}),
		...[...state].map(([member, schema]) => {
			const node: JsonValue = followed.has(member)
				? { state: schema.normal, followed: true }
				: { state: schema.normal };
			return [member, node] as const;
		}),
		...[...events].map(([member, schema]) => [member, { event: schema.normal }] as const),
		// A host-keyed member's kind joins its node: string-keyed members keep their fingerprints.
		...[...keyed].map(([member, { normal, key }]) => {
			const node: JsonValue = key === undefined ? { keyed: normal } : { keyed: normal, key: key.kind };
			return [member, node] as const;
		}),
		...[...methods].map(
			([member, { args, result }]) => [member, { args: args.normal, result: result.normal }] as const,
		),
	]);
}

function sortedDict(entries: (readonly [string, JsonValue])[]): JsonValue {
	return Object.fromEntries(entries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
}

/** 16 hex characters from two 32-bit FNV-1a lanes (different offset bases and primes) over the UTF-8 bytes. */
export function hash64(text: string): string {
	let low = 0x811c9dc5;
	let high = 0xcbf29ce4;
	for (const byte of new TextEncoder().encode(text)) {
		low = Math.imul(low ^ byte, 0x01000193);
		high = Math.imul(high ^ byte, 0x01000197);
	}
	return hex(high) + hex(low);
}

function hex(lane: number): string {
	return (lane >>> 0).toString(16).padStart(8, "0");
}
