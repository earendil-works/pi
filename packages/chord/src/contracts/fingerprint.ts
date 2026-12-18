// Fingerprints: the normal form of a contract version and its portable 64-bit hash, and a schema's alone (what
// documents and an app's own stored shapes keep). Not a security boundary.

import type { JsonValue } from "../json.ts";
import type { Kind, MembersData, TickData, VersionData } from "./contract.ts";
import type { Change } from "./history.ts";
import type { ParamsData } from "./params.ts";
import type { Schema } from "./schema.ts";
import { snapshotSchema } from "./snapshot.ts";
import type { VersionTicks } from "./ticks.ts";

/**
 * Version of the normal form; changing the normal form changes it and is a link-protocol change. It stays 2 although
 * a remote contract's node changed in slice 15 (grantable members and flags) and with D149 (ticks): documents' stored
 * fingerprints carry it, and a remote node of another shape changes the remote fingerprints by itself.
 */
export const NORMAL_FORM_VERSION = 2;

/**
 * Materializes a version with its fingerprint: `hash64` of `JSON.stringify({ normalFormVersion, value })` over the
 * normal form `{ kind: "local", params, members }` or `{ kind: "remote", params, members, ticks }`, `ticks` sorted by
 * name, each `{ name, gives }` with `gives` sorted (a tick's label is not in it; a followed state member's node says
 * so). The fingerprint is computed at its first read, once: only a version a link binds or compares needs it, and a
 * process declares thousands it never binds (every plugin's copy of every contract it imports, each version of each).
 */
export function materialize(
	kind: Kind,
	params: ParamsData,
	version: number,
	members: MembersData,
	followed: ReadonlySet<string>,
	{ ticks, grantable, step }: VersionTicks,
	changes: readonly Change[],
): VersionData {
	const tickNames = ticks.map(({ name }) => name);
	const grants = [...tickNames, ...grantable].sort();
	let fingerprint: string | undefined;
	return {
		version,
		get fingerprint() {
			fingerprint ??= fingerprintOf(versionNormal(kind, params, members, followed, ticks));
			return fingerprint;
		},
		members,
		ticks,
		tickNames,
		grantable,
		followed,
		grants,
		changes,
		tickStep: step,
	};
}

/** A version's normal form, the fingerprint's input (see `materialize`). */
function versionNormal(
	kind: Kind,
	params: ParamsData,
	members: MembersData,
	followed: ReadonlySet<string>,
	ticks: readonly TickData[],
): JsonValue {
	const normalMembers = membersNormal(members, followed);
	return kind === "local"
		? { kind, params: params.normal, members: normalMembers }
		: { kind, params: params.normal, members: normalMembers, ticks: ticksNormal(ticks) };
}

/** Ticks (sorted by name, their `gives` sorted) as the normal form has them: names and what they give, no labels. */
export function ticksNormal(ticks: readonly TickData[]): JsonValue {
	return ticks.map(({ name, gives }) => ({ name, gives: [...gives] }));
}

/**
 * The fingerprint of `schema`'s normal form (annotations left out, keys sorted), a document's: what an app keeps with a
 * stored shape of its own to tell, at its next declaration, the same shape built anew (the same fingerprint) from a
 * changed one at the same version. Throws an Error naming `name` for a schema outside Chord's vocabulary.
 */
export function schemaFingerprint(schema: Schema, name: string): string {
	return fingerprintOf(snapshotSchema(schema, name).normal);
}

/** `hash64` of `JSON.stringify({ normalFormVersion, value: normal })`: the fingerprint of a normal form. */
export function fingerprintOf(normal: JsonValue): string {
	return hash64(JSON.stringify({ normalFormVersion: NORMAL_FORM_VERSION, value: normal }));
}

/**
 * Members as a sorted dictionary of `{ state }` (`{ state, followed: true }` for a followed one, ERNDL-1242),
 * `{ args, result }`, `{ keyed }` (`{ keyed, key }` keyed by a host kind), `{ event }`, `{ ordered: { item, key,
 * order, direction } }` or `{ cached: { <cache>: { row, key, indexes, ordered } } }` (slice 6a §12, decision "Events:
 * fire-and-forget members", ERNDL-1317, ERNDL-1354: a node of its own per kind, so contracts without keyed, event,
 * ordered or `cached` members keep their fingerprints and `NORMAL_FORM_VERSION` stays; so do contracts without
 * followed members).
 */
function membersNormal(
	{ state, methods, keyed, events, queries, ordered, cached }: MembersData,
	followed: ReadonlySet<string>,
): JsonValue {
	return sortedDict([
		// A `queries` member's node is its own (slice 14): contracts without one keep their fingerprints.
		...[...queries].map(([member, { item, args }]) => {
			const named = sortedDict([...args].map(([query, schema]) => [query, schema.normal] as const));
			return [member, { queries: item.normal, args: named }] as const;
		}),
		...[...ordered].map(([member, { item, key, order, direction }]) => {
			const node: JsonValue = { ordered: { item: item.normal, key: [...key], order: [...order], direction } };
			return [member, node] as const;
		}),
		...[...cached].map(([member, facts]) => {
			const node: JsonValue = { cached: sortedDict([...facts].map(([name, fact]) => [name, fact.normal] as const)) };
			return [member, node] as const;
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
	const bytes = new TextEncoder().encode(text);
	// An indexed loop: `for…of` over the bytes runs the iterator protocol per byte, a third of this loop's speed.
	for (let at = 0; at < bytes.length; at++) {
		const byte = bytes[at]!;
		low = Math.imul(low ^ byte, 0x01000193);
		high = Math.imul(high ^ byte, 0x01000197);
	}
	return hex(high) + hex(low);
}

function hex(lane: number): string {
	return (lane >>> 0).toString(16).padStart(8, "0");
}
