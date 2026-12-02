// The type-level history of a contract: every version's members and the changes that produced it.

import type { CachedMember } from "./cached.ts";
import type { OrderedMember } from "./ordered.ts";
import type { Followed, Method, QueriesMember, Schema } from "./schema.ts";

/**
 * A contract's members at one version: state schemas (a state member possibly followed: `listOf`, `whileFollowed`),
 * method signatures and event schemas.
 */
export type MembersShape = {
	readonly state: { readonly [member: string]: StateDeclaration };
	readonly methods: { readonly [member: string]: Method };
	/** A local contract's keyed state members (slice 6a §12). */
	readonly keyed?: { readonly [member: string]: Schema };
	/** Event members: the schemas of the values the object emits (decision "Events: fire-and-forget members"). */
	readonly events?: { readonly [member: string]: Schema };
	/** A local contract's `queries` members (slice 14 §3.1). */
	readonly queries?: { readonly [member: string]: QueriesMember };
	/** A local contract's ordered members (ERNDL-1317). */
	readonly ordered?: { readonly [member: string]: OrderedMember };
	/** A local contract's `cached` members (ERNDL-1354). */
	readonly cached?: { readonly [member: string]: CachedMember };
};

/** A state member's declaration: a schema, possibly followed. */
export type StateDeclaration = Schema | Followed;

/**
 * What one edit changed: one side of one member; `keyed` for a local contract's keyed member (slice 7b), `event` for an
 * event member.
 */
export type Change = readonly [member: string, side: "state" | "args" | "result" | "keyed" | "event"];

/**
 * A remote contract's ticks at one version, by name: the members and ticks each gives (a local contract has none). A
 * member some tick gives is there for a caller only if a granted tick gives it.
 */
export type TicksShape = { readonly [tick: string]: { readonly gives: readonly string[] } };

/**
 * One version: its number as digits, its members, its ticks, and the changes that produced it (`never` for a base).
 */
type Step = {
	readonly version: string;
	readonly members: MembersShape;
	readonly ticks: TicksShape;
	readonly changes: Change;
};

/** Every version from the base, oldest first. */
export type History = readonly Step[];

export type CurrentStep<H extends History> = H extends readonly [...Step[], infer Last extends Step] ? Last : never;

export type StepAt<H extends History, V extends string> = Extract<H[number], { readonly version: V }>;

/** Versions before the current one. */
export type OlderVersions<H extends History> = H extends readonly [...infer Older extends Step[], Step]
	? Older[number]["version"]
	: never;

/** Every change made after version `V`. */
export type ChangesAfter<H extends readonly Step[], V extends string> = H extends readonly [
	infer First extends Step,
	...infer Rest extends Step[],
]
	? First["version"] extends V
		? Rest[number]["changes"]
		: ChangesAfter<Rest, V>
	: never;

/** `N + 1` on decimal digits, so versions beyond 9 and 99 stay literal. */
export type Increment<N extends string> = N extends `${infer Init}9`
	? `${Init extends "" ? "1" : Increment<Init>}0`
	: { [D in keyof NextDigit]: N extends `${infer Init}${D}` ? `${Init}${NextDigit[D]}` : never }[keyof NextDigit];

type NextDigit = { "0": "1"; "1": "2"; "2": "3"; "3": "4"; "4": "5"; "5": "6"; "6": "7"; "7": "8"; "8": "9" };
