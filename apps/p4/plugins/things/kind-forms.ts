// Each kind as this store last registered it (`p4.things.kind-forms`, a cached table): the form of its
// summary in use (`summaries.ts`) and a thing kind's ticks (its contract's version, whom each tick is for, the lowest
// rung that has it, the ticks each gives, and whether a nearer thing of it overrides those above: what its rung table is
// built from). Recorded by one commit for every kind whose row a registration finds otherwise (the store's registry
// handlers, and a fact write that judges its kind first), the row put whole. A kind uninstalled since is answered by
// its recorded ticks (`lookup.ts`): its things stay in the lists of those let in on them, marked not available (target
// §14), as before it went, until its next registration records it anew; a kind never registered on this store has
// none, and its things answer nobody.

import {
	type CachedRead,
	type Context,
	isChordError,
	type KindName,
	reportError,
	type TableItem,
	ticksOf,
} from "@earendil-works/p4/v1";
import { type KindInfo, tickFor } from "./kind.ts";
import { sameReach } from "./rungs.ts";
import type { SummaryForm } from "./summary.ts";
import type { RecordedTicks } from "./tables.ts";

/** A kind's recorded row as the cache holds it: its summary's form (`undefined`: none recorded) and its ticks. */
export type KindForm = {
	readonly kind: KindName;
	readonly summary: SummaryForm | undefined;
	readonly ticks: RecordedTicks | undefined;
};

/** A row of `p4.things.kind-forms` as the store puts it. */
export type KindFormRow = {
	readonly kind: KindName;
	readonly version: number;
	readonly fingerprint: string;
	readonly ticks: RecordedTicks | null;
};

/** The cache's record of a stored row: a summary of version 0 is none. */
export function kindFormOf(row: KindFormRow): KindForm {
	return {
		kind: row.kind,
		summary: row.version === 0 ? undefined : { version: row.version, fingerprint: row.fingerprint },
		ticks: row.ticks ?? undefined,
	};
}

/** Puts `rows` (one commit). */
export type WriteForms = (rows: readonly KindFormRow[], ctx: Context) => Promise<unknown>;

/** Records what the store registers now where its recorded row differs (see the file's head). */
export class FormRecorder {
	readonly #forms: CachedRead<KindForm, { readonly kind: KindName }>;
	readonly #followed: (kind: KindName) => SummaryForm | undefined;
	readonly #write: WriteForms;

	/** Over the recorded rows `forms` (the cache), with the summary forms this store follows (`followed`). */
	constructor(
		forms: CachedRead<KindForm, { readonly kind: KindName }>,
		followed: (kind: KindName) => SummaryForm | undefined,
		write: WriteForms,
	) {
		this.#forms = forms;
		this.#followed = followed;
		this.#write = write;
	}

	/**
	 * Records each of `kinds` whose row differs from what is registered now (`registered`, the thing kinds) and the
	 * summary form followed, in one commit (none when nothing differs); a failed commit is the store's failure,
	 * reported, and the next registration records again. One the store attempt's end let go of (`released`) is no
	 * failure: the next attempt records at its start.
	 */
	record(registered: ReadonlyMap<KindName, TableItem<KindInfo>>, kinds: Iterable<KindName>, ctx: Context): void {
		const rows: KindFormRow[] = [];
		for (const kind of kinds) {
			const recorded = this.#forms.get({ kind });
			const info = registered.get(kind)?.value;
			const summary = this.#followed(kind) ?? recorded?.summary;
			const ticks = info === undefined ? recorded?.ticks : recordedTicksOf(info);
			if (sameForm(recorded?.summary, summary) && sameTicks(recorded?.ticks, ticks)) continue;
			rows.push({
				kind,
				version: summary?.version ?? 0,
				fingerprint: summary?.fingerprint ?? "",
				ticks: ticks ?? null,
			});
		}
		if (rows.length === 0) return;
		this.#write(rows, ctx).catch((error) => {
			if (!(isChordError(error) && error.code === "released"))
				reportError("things: recording the kinds' forms failed", error, ctx);
		});
	}
}

/** Kind `info`'s ticks as recorded (see `RecordedTicks`), made once per registration's data. */
export function recordedTicksOf(info: KindInfo): RecordedTicks {
	let ticks = recorded.get(info);
	if (ticks === undefined) {
		ticks = {
			version: info.contract.version,
			ticks: declaredTicksOf(info),
			override: info.override,
		};
		recorded.set(info, ticks);
	}
	return ticks;
}

/** Each kind's recorded ticks, by its registration's data: let go with it. */
const recorded = new WeakMap<KindInfo, RecordedTicks>();

/**
 * The ticks of `info`'s contract the things layer knows (those with a `for`: a workspace's internal ones are none of
 * them), each with whom it is for, its reach and the known ticks it gives directly.
 */
export function declaredTicksOf(info: KindInfo): RecordedTicks["ticks"] {
	return ticksOf(info.contract).flatMap(({ name, gives }) => {
		const forWhom = tickFor(info, name);
		return forWhom === undefined
			? []
			: [
					{
						name,
						for: forWhom,
						// Each of the contract's ticks has its reach (`atLeast` in `defineThing` and `Kind.evolve`).
						atLeast: info.atLeast[name]!,
						gives: gives.filter((member) => tickFor(info, member) !== undefined),
					},
				];
	});
}

/** Whether two summary forms are the same, field by field. */
function sameForm(a: SummaryForm | undefined, b: SummaryForm | undefined): boolean {
	return a === b || (a?.version === b?.version && a?.fingerprint === b?.fingerprint);
}

/** Whether two recorded ticks say the same, field by field. */
function sameTicks(a: RecordedTicks | undefined, b: RecordedTicks | undefined): boolean {
	if (a === b) return true;
	if (a === undefined || b === undefined) return false;
	return (
		a.version === b.version &&
		a.override === b.override &&
		a.ticks.length === b.ticks.length &&
		a.ticks.every(
			(tick, i) =>
				tick.name === b.ticks[i]!.name &&
				tick.for === b.ticks[i]!.for &&
				sameReach(tick.atLeast, b.ticks[i]!.atLeast) &&
				sameNames(tick.gives, b.ticks[i]!.gives),
		)
	);
}

/** Whether two lists of names are the same, in order. */
function sameNames(a: readonly string[], b: readonly string[]): boolean {
	return a.length === b.length && a.every((name, i) => name === b[i]);
}
