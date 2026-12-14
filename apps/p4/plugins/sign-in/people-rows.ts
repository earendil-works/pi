// `SignIns.people` (`contract.server.ts`): every person's sign-ins counted, one row per person with at least one, by
// person id, as an ordered source over the sign-ins' cache (their person and last use, kept in memory by `SignIns`). It
// counts every person once when a list attaches, then recounts only the persons a commit touched (a sign-in used, made
// or ended) and tells their rows as splices: an unchanged person keeps their row object, so a sign-in's once-a-minute
// use costs its person's recount and one splice, never a regrouping of everyone.

import {
	BACKGROUND_CONTEXT,
	type EpochMs,
	type FollowAttach,
	type FollowObserver,
	type PersonId,
} from "@earendil-works/p4/v1";
import type { PersonSignIns } from "./contract.ts";

/** A sign-in as the count reads it: its person and its last use. */
type Counted = { readonly person: PersonId; readonly lastUsedAt: EpochMs };

/** The sign-ins' cache as the count reads it: every row, a person's rows (index `of`), and each commit's changes. */
export type CountedSignIns = {
	rows(): IterableIterator<Counted>;
	index(name: "of"): { get(person: PersonId): ReadonlyMap<unknown, Counted> };
	subscribe(
		listener: (
			changes: readonly { readonly before: Counted | undefined; readonly after: Counted | undefined }[],
		) => void,
	): () => void;
};

/** The rows' op as Chord's watch takes it: a top-level splice. */
type Splice = ["p", [], number, number, PersonSignIns[]];

/** The attach of `SignIns.people` over `signIns` (see the file's head). */
export function peopleRows(signIns: CountedSignIns): FollowAttach<PersonSignIns[]> {
	return async (observer: FollowObserver<PersonSignIns[]>) => {
		let shown = countedByPerson(signIns.rows());
		const stop = signIns.subscribe((changes) => {
			const touched = new Set<PersonId>();
			for (const { before, after } of changes) {
				if (before !== undefined) touched.add(before.person);
				if (after !== undefined) touched.add(after.person);
			}
			const { rows, ops } = recounted(shown, touched, signIns);
			if (ops.length === 0) return;
			shown = rows;
			// Told inside the commit's publication, so its frames go with the commit's.
			observer.advance({ kind: "value", value: rows, ops, retired: false }, BACKGROUND_CONTEXT);
		});
		return { value: shown, detach: stop };
	};
}

/** One row per person with sign-ins in `rows`: how many, and the latest last use; by person id. */
function countedByPerson(rows: Iterable<Counted>): PersonSignIns[] {
	const byPerson = new Map<PersonId, PersonSignIns>();
	for (const { person, lastUsedAt } of rows) {
		const seen = byPerson.get(person);
		byPerson.set(person, {
			person,
			count: (seen?.count ?? 0) + 1,
			lastUsedAt: seen === undefined || lastUsedAt > seen.lastUsedAt ? lastUsedAt : seen.lastUsedAt,
		});
	}
	return [...byPerson.values()].sort((a, b) => compare(a.person, b.person));
}

/**
 * `shown` with the rows of the persons `touched` counted again from their sign-ins now: a new array and its splices in
 * ascending order (none when every touched person's row is as it was).
 */
function recounted(
	shown: PersonSignIns[],
	touched: ReadonlySet<PersonId>,
	signIns: CountedSignIns,
): { readonly rows: PersonSignIns[]; readonly ops: Splice[] } {
	let rows = shown;
	const ops: Splice[] = [];
	// In the rows' order: each splice's place counts the splices before it, so the ops ascend.
	for (const person of [...touched].sort(compare)) {
		const row = rowOf(person, signIns.index("of").get(person).values());
		const at = placeOf(rows, person);
		const there = rows[at]?.person === person ? rows[at] : undefined;
		if (row === undefined && there === undefined) continue;
		if (row !== undefined && there?.count === row.count && there.lastUsedAt === row.lastUsedAt) continue;
		const removed = there === undefined ? 0 : 1;
		const added = row === undefined ? [] : [row];
		rows = rows.toSpliced(at, removed, ...added);
		ops.push(["p", [], at, removed, added]);
	}
	return { rows, ops };
}

/** Person `person`'s row from their sign-ins `theirs`: none without one. */
function rowOf(person: PersonId, theirs: Iterable<Counted>): PersonSignIns | undefined {
	let count = 0;
	let lastUsedAt: EpochMs | undefined;
	for (const signIn of theirs) {
		count++;
		if (lastUsedAt === undefined || signIn.lastUsedAt > lastUsedAt) lastUsedAt = signIn.lastUsedAt;
	}
	return lastUsedAt === undefined ? undefined : { person, count, lastUsedAt };
}

/** Where `person`'s row is or goes in `rows` (by person id): the first row whose person is not before theirs. */
function placeOf(rows: readonly PersonSignIns[], person: PersonId): number {
	let low = 0;
	let high = rows.length;
	while (low < high) {
		const middle = (low + high) >>> 1;
		if (compare(rows[middle]!.person, person) < 0) low = middle + 1;
		else high = middle;
	}
	return low;
}

/** -1, 0 or 1 as `a` sorts before, with or after `b`, by UTF-16 code unit (as Chord compares the rows' order). */
function compare(a: string, b: string): number {
	return a < b ? -1 : a > b ? 1 : 0;
}
