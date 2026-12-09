// What an attempt's state members read (ERNDL-1242): the graph from each member through the derives it reads and the
// arguments of the readers it reads. Two rules walk it, once per attempt, right after its derives are attached:
// - the list rule (decision 138): a plain state member may not reach a list or a followed member: a `self.list` value
//   of its own, or a followed member of a reference (`listOf`, `whileFollowed`). A plain member is followed by its
//   object for as long as the object lives, so a list behind it would run for every holder, watched or not. Staging's
//   recording `self` makes the same check on the handles it recorded (a reload whose new code breaks the rule keeps
//   the plugin on its old code).
// - which readers run only while followed: those the followed members read and no plain member does. Every other
//   reader (one a plain member reads, or one only a method reads, through a derive's `value`) runs as long as its
//   object lives, as before followed members.
// Whether anything can reach a followed member of a reference at all (`getsFollowed`) decides whether the list rule
// walks, and whether an admission follows its decision.

import type { Contract } from "../contracts/index.ts";
import { currentVersion } from "../contracts/internal.ts";
import { Derive, type DeriveInput } from "../state/internal.ts";
import { List } from "./list.ts";
import { OrderedList } from "./ordered-list.ts";
import type { Reader } from "./query-reader.ts";
import { ReferenceSource } from "./reference-source.ts";

/**
 * What one node of an implementation's graph is to the walk: a list or a followed member (`what` names it: a list, a
 * reference's followed member) or another node, with what it reads (`undefined` from `nodeOf` for a node that reads
 * nothing the walk follows).
 */
export type ReadNode =
	| { readonly kind: "followed"; readonly what: string; readonly sources: readonly unknown[] }
	| { readonly kind: "reads"; readonly sources: readonly unknown[] };

/**
 * Refuses an implementation in which a plain state member (one of `members` not in `followed`) reaches a followed
 * source: throws naming the member and the source (its caller adds the object). `nodeOf` tells what a node is
 * (`undefined`: it reads nothing the walk follows). Each node is visited once, however many members reach it.
 */
export function checkListRule(
	members: Iterable<readonly [string, unknown]>,
	followed: ReadonlySet<string>,
	nodeOf: (node: unknown) => ReadNode | undefined,
): void {
	const visited = new Set<unknown>();
	const pending: unknown[] = [];
	for (const [member, source] of members) {
		if (followed.has(member)) continue;
		const reached = walk(source, nodeOf, visited, pending);
		if (reached !== undefined) {
			const rule = "a plain member may not read a list or a followed member (mark it listOf or whileFollowed)";
			throw new Error(`state member "${member}" reaches ${reached}: ${rule}`);
		}
	}
}

/**
 * Whether `references` (an attempt's or a decision's, by the contract each got) include one to a contract whose version
 * has followed members: only then can a plain member or a decision reach a followed member (decision 138).
 */
export function getsFollowed(references: readonly { readonly contract: Contract }[]): boolean {
	// Indexed: asked by every attempt and decision, most with no followed member to find.
	for (let at = 0; at < references.length; at++) {
		if (currentVersion(references[at]!.contract).followed.size > 0) return true;
	}
	return false;
}

/** The node of a list named `name` reading `sources` (its arguments'; staging records one per `self.list`). */
export function listNode(name: string, sources: readonly unknown[]): ReadNode {
	return { kind: "followed", what: `list "${name}"`, sources };
}

/**
 * The node of followed member `member` of a reference to `label` (staging records one per `self.get`): what it reads
 * is its own object's.
 */
export function followedMemberNode(member: string, label: string): ReadNode {
	return { kind: "followed", what: `followed member "${member}" of ${label}`, sources: NO_SOURCES };
}

const NO_SOURCES: readonly unknown[] = [];

/**
 * The sources of `readers` the followed members of `members` reach: those that run only while followed (a plain member
 * reaching one too follows it for its object's life anyway).
 */
export function followedReads(
	members: Iterable<readonly [string, unknown]>,
	followed: ReadonlySet<string>,
	nodeOf: (node: unknown) => ReadNode | undefined,
): ReadonlySet<unknown> {
	const reached = new Set<unknown>();
	const pending: unknown[] = [];
	for (const [member, source] of members) if (followed.has(member)) walk(source, nodeOf, reached, pending);
	return reached;
}

/**
 * Walks from `source` through what each node reads, each node once (`visited`, shared across walks; `pending` the
 * walk's own stack, reused); what the first list or followed member it reaches that it had not visited is,
 * `undefined` for none.
 */
function walk(
	source: unknown,
	nodeOf: (node: unknown) => ReadNode | undefined,
	visited: Set<unknown>,
	pending: unknown[],
): string | undefined {
	let reached: string | undefined;
	pending.push(source);
	for (let next = pending.pop(); next !== undefined; next = pending.pop()) {
		if (visited.has(next)) continue;
		visited.add(next);
		const node = nodeOf(next);
		if (node === undefined) continue;
		if (node.kind === "followed") reached ??= node.what;
		for (const read of node.sources) pending.push(read);
	}
	return reached;
}

/**
 * What a node of an attempt is to the walk: a list or a reference's followed member (`followed` nodes), a derive's
 * sources, another reader's arguments' source (`readers`, by their sources); anything else (a document, a reference's
 * plain member) reads nothing it follows.
 */
export function attemptNodes(readers: readonly Reader[]): (node: unknown) => ReadNode | undefined {
	const argumentsOf = new Map<DeriveInput, DeriveInput>();
	for (const reader of readers) {
		const args = reader.argumentsSource;
		if (args !== undefined) argumentsOf.set(reader.source, args);
	}
	return (node) => {
		if (node instanceof Derive) return { kind: "reads", sources: node.sources };
		if (node instanceof ReferenceSource) {
			const followed = node.followedMember;
			return followed === undefined ? undefined : followedMemberNode(followed.member, followed.reference.label);
		}
		const args = argumentsOf.get(node as DeriveInput);
		const sources = args === undefined ? NO_SOURCES : [args];
		if (node instanceof List || node instanceof OrderedList) return listNode(node.name, sources);
		return args === undefined ? undefined : { kind: "reads", sources };
	};
}
