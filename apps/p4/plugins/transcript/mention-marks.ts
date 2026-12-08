// The composer's marks on mentions the agent can't read (target §6, "Access"): 300 ms after the set of mention chips
// changes, at once when the composer gets the focus from outside, and when the placing view's `check` arrives or
// changes (`Mentions.check` on the session's worker: a restored draft is checked once the hold is live), the composer
// asks `check` about its first `MENTIONS_MAX` mention chips (a send refuses more; `check` takes no more) and marks those
// answered `unavailable`; it also keeps which chips the last answer covered (`checked`: a chip shows it, so a test
// waits for the answer, not for time). The answers are kept by subject while the subject is in the draft: a changed set
// of chips asks only about the subjects it has no answer for (a check opens each thing on the worker: a draft's fifth
// chip costs one, not five), and a subject that leaves the draft (its chip deleted, the draft sent) loses its answer, so
// the next draft asks again; the focus from outside and a new `check` ask about every chip again and replace them (a
// grant may have changed meanwhile). An answer to an older ask is dropped, and so is an ask under way once the set of
// chips changes; a failed ask keeps the marks and the answers as they were (a recheck cut short is owed: the next ask
// asks about every chip). No `check`: nothing is asked, nothing marked.

import { Composer } from "@earendil-works/elanor-react";
import { BACKGROUND_CONTEXT, MENTIONS_MAX, type MentionAvailability, withCancel } from "@earendil-works/p4/v1";
import type { Message, MessageChip } from "./chips.tsx";
import type { ComposerProps } from "./contract.web.ts";

/** What the composer's chips show: the ids of those the agent can't read, and of those the last answer covered. */
export type Marks = { readonly unavailable: ReadonlySet<string>; readonly checked: ReadonlySet<string> };

/** The marks of one composer, for `useSyncExternalStore`. */
export type MentionMarks = {
	readonly read: () => Marks;
	readonly subscribe: (changed: () => void) => () => void;
	/** The composer's value changed: asks again 300 ms after its set of mention chips changed. */
	readonly track: (value: Message) => void;
	/** Asks again now about every chip (the composer got the focus, or `check` arrived or changed). */
	readonly recheck: () => void;
	/** Stops asking (the composer went). */
	readonly close: () => void;
};

/** A composer's check, as `ComposerProps.check` gives it. */
type Check = NonNullable<ComposerProps["check"]>;

/** A mention chip of the composer's value. */
type MentionChip = Extract<MessageChip, { kind: "mention" }>;

/** How long the set of chips stays unchanged before it is checked. */
export const CHECK_PAUSE_MS = 300;

const NONE: Marks = { unavailable: new Set(), checked: new Set() };

/** The marks of a composer whose current `check` is `checkOf()`. */
export function mentionMarks(checkOf: () => Check | undefined): MentionMarks {
	let marked: Marks = NONE;
	let chips: readonly MentionChip[] = [];
	/** The answers by subject (`subjectKey`), of the subjects in the draft's checked chips only. */
	let known: ReadonlyMap<string, MentionAvailability> = new Map();
	/** Whether the next ask asks about every chip (a recheck not answered yet). */
	let everyChip = false;
	let timer: ReturnType<typeof setTimeout> | undefined;
	let asking: { cancel: () => void } | undefined;
	const subscribers = new Set<() => void>();
	const set = (next: Marks) => {
		if (same(next.unavailable, marked.unavailable) && same(next.checked, marked.checked)) return;
		marked = next;
		for (const changed of subscribers) changed();
	};
	/** Keeps only the answers of subjects among the draft's first `MENTIONS_MAX` chips (one sent: none). */
	const keep = () => {
		const kept = new Set(chips.slice(0, MENTIONS_MAX).map(subjectKey));
		if ([...known.keys()].every((key) => kept.has(key))) return;
		known = new Map([...known].filter(([key]) => kept.has(key)));
	};
	/** The marks of chips `asked` from the answers known. */
	const show = (asked: readonly MentionChip[]) =>
		set({
			unavailable: new Set(
				asked.flatMap((chip) => (known.get(subjectKey(chip)) === "unavailable" ? [chip.id] : [])),
			),
			checked: new Set(asked.flatMap((chip) => (known.has(subjectKey(chip)) ? [chip.id] : []))),
		});
	const ask = () => {
		clearTimeout(timer);
		timer = undefined;
		asking?.cancel();
		const check = checkOf();
		const asked = chips.slice(0, MENTIONS_MAX);
		if (check === undefined || asked.length === 0) return set(NONE);
		const all = everyChip;
		// One question per subject: two chips of one thing are asked about once.
		const questions = new Map<string, MentionChip>();
		for (const chip of asked) {
			const key = subjectKey(chip);
			if (all || !known.has(key)) questions.set(key, chip);
		}
		if (questions.size === 0) return show(asked);
		const { context, cancel } = withCancel(BACKGROUND_CONTEXT);
		asking = { cancel };
		check(
			[...questions.values()].map(({ type, subject }) => ({ type, subject })),
			context,
		).then(
			(answers) => {
				if (context.abortSignal?.aborted === true) return;
				const next = new Map(all ? [] : known);
				for (const [index, key] of [...questions.keys()].entries()) next.set(key, answers[index]!);
				known = next;
				// A chip that left the draft while it was asked about keeps no answer.
				keep();
				if (all) everyChip = false;
				show(asked);
			},
			() => {
				// A failed ask (the worker away, the hold reloading) keeps the marks: the send decides again.
			},
		);
	};
	return {
		read: () => marked,
		subscribe: (changed) => {
			subscribers.add(changed);
			return () => {
				subscribers.delete(changed);
			};
		},
		track: (value) => {
			const now = value.filter(
				(segment): segment is MentionChip => Composer.isChip(segment) && segment.kind === "mention",
			);
			// One pass: typing between unchanged chips asks nothing (a moved chip, only about what has no answer).
			const same = now.length === chips.length && now.every((chip, index) => chip.id === chips[index]!.id);
			chips = now;
			if (same) return;
			// An answer about the chips before the change answers none of them now (a chip removed and put back
			// meanwhile is asked about again): the ask under way is dropped at once, not at the next ask.
			asking?.cancel();
			// A subject that left the draft (a chip deleted, the draft sent) is asked about again when it comes back.
			keep();
			clearTimeout(timer);
			timer = setTimeout(ask, CHECK_PAUSE_MS);
		},
		recheck: () => {
			everyChip = true;
			ask();
		},
		close: () => {
			clearTimeout(timer);
			asking?.cancel();
		},
	};
}

/** What a chip's answer is kept by: its type and subject (the same thing in two chips is one answer). */
function subjectKey({ type, subject }: MentionChip): string {
	return `${type} ${JSON.stringify(subject)}`;
}

/** Whether sets `a` and `b` hold the same ids. */
function same(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
	return a.size === b.size && [...a].every((id) => b.has(id));
}
