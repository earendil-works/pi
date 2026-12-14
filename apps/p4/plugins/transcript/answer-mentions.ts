// What an answer mentions (target §18, "Mentions on the page"): an answer is the agent's text, with no mentions stored
// beside it, so the transcript reads the forms agents write by themselves (and the mentions prompt section asks for)
// and draws each as the chip of the mention it names, never guessing. A label after `@` (`@deploy.md`, `@Anna Lee`)
// names a mention the conversation's inputs carry, or a person of the session, by that exact label; a path (in a code
// span, as a link's target, a `file://` address, or a full or `~/` path in the text) goes to the mention type that
// reads paths, which decides what it names (`PathReader`, `path-mentions.ts`). Everything else stays as written. Pure
// functions; `known-mentions.ts` keeps a conversation's labels, `answer-chips.tsx` draws.

import { fileUrlPath, isFullPath, type PersonId } from "@earendil-works/p4/v1";
import { inputMentions } from "@earendil-works/p4/v1/harness";
import { type MentionTypeName, PartyMention } from "@earendil-works/p4/v1/mentions";
import type { TranscriptItem } from "@earendil-works/p4/v1/web";

/** A mention an answer may name by its label: its type, what it names, and the label. */
export type Known = { readonly type: MentionTypeName; readonly subject: unknown; readonly label: string };

/** The mentions an answer may name by label. */
export type KnownLabels = {
	/** By label: the session's people, then the conversation's inputs' mentions (the newest of a label wins). */
	readonly byLabel: ReadonlyMap<string, Known>;
	/** The labels, longest first: `@Anna Lee` is read before `@Anna`. */
	readonly labels: readonly string[];
};

/** No mention known by label. */
export const NO_LABELS: KnownLabels = { byLabel: new Map(), labels: [] };

/** A person of the session as its people list gives them: the party and the name. */
export type Person = { readonly person: PersonId; readonly name: string };

/** The mentions the conversation's inputs carry in `items`, in order, each the stored object. */
export function mentionsOf(items: readonly TranscriptItem[]): readonly Known[] {
	return mentionsAfter(items, NO_ITEMS, NO_KNOWN);
}

const NO_ITEMS: readonly TranscriptItem[] = [];

const NO_KNOWN: readonly Known[] = [];

/**
 * `items`' mentions, given `before`'s (`known`): when `items` only grew at its end (a commit; the items before are the
 * same objects), `known` extended by the new items' alone (`known` itself when they add none: no copy per commit),
 * else all read again (a page loaded above, a gap filled).
 */
export function mentionsAfter(
	items: readonly TranscriptItem[],
	before: readonly TranscriptItem[],
	known: readonly Known[],
): readonly Known[] {
	const grew = items.length >= before.length && before.every((item, at) => item === items[at]);
	let found: Known[] | undefined = grew ? undefined : [];
	for (let at = grew ? before.length : 0; at < items.length; at++) {
		const item = items[at]!;
		if (item.kind !== "entry") continue;
		const added = inputMentions(item.entry);
		if (added.length === 0) continue;
		found ??= [...known];
		found.push(...added);
	}
	return found ?? known;
}

/** Whether `a` and `b` hold the same mentions (the same stored objects) in the same order. */
export function sameMentions(a: readonly Known[], b: readonly Known[]): boolean {
	return a === b || (a.length === b.length && a.every((mention, index) => mention === b[index]));
}

/** The mentions known by label from the session's `people` and the inputs' `mentions`. */
export function knownLabels(people: readonly Person[], mentions: readonly Known[]): KnownLabels {
	const byLabel = new Map<string, Known>();
	for (const { person, name } of people)
		byLabel.set(name, { type: PartyMention.name, subject: { kind: "person", person }, label: name });
	for (const mention of mentions)
		byLabel.set(mention.label, { type: mention.type, subject: mention.subject, label: mention.label });
	const labels = [...byLabel.keys()].sort((a, b) => b.length - a.length);
	return { byLabel, labels };
}

/** A run of an answer's text: words as written, a known mention named with `@`, or a path with its chip's label. */
export type Run =
	| { readonly kind: "words"; readonly text: string }
	| { readonly kind: "mention"; readonly text: string; readonly known: Known }
	| { readonly kind: "path"; readonly text: string; readonly path: string; readonly label: string };

/**
 * Where a mention in text may start: an `@`, a `file://` address, or a full (`/…`, a Windows drive's `C:\…`) or `~/`
 * path at a word's start (after the text's start, a space or an opening parenthesis).
 */
const STARTS = /@|file:\/\/|(?<=^|[\s(])(?:~?\/|~\\|[A-Za-z]:[\\/])/g;

/** The end of a path in text: the first space, quote, angle bracket, backtick or parenthesis. */
const PATH_RUN = /^[^\s<>"'`()]+/;

/** What closes a sentence after a path: not part of it. */
const TRAILING = /[.,;:!?]+$/;

/** `text` (a run of an answer's words) in runs: each `@label` of `known` and each path its own, the rest words. */
export function runsOf(text: string, known: KnownLabels): readonly Run[] {
	const runs: Run[] = [];
	let from = 0;
	for (const match of text.matchAll(STARTS)) {
		const at = match.index;
		// A start inside a mention already taken (a path's `/`s) is part of it.
		if (at < from) continue;
		const found = match[0] === "@" ? mentionAt(text, at, known) : pathAt(text, at);
		if (found === undefined) continue;
		if (at > from) runs.push({ kind: "words", text: text.slice(from, at) });
		runs.push(found);
		from = at + found.text.length;
	}
	if (from < text.length) runs.push({ kind: "words", text: text.slice(from) });
	return runs;
}

/** The known mention named at `at` (an `@` starting a word, its label ending one), if any. */
function mentionAt(text: string, at: number, known: KnownLabels): Run | undefined {
	if (at > 0 && WORD.test(text[at - 1]!)) return undefined;
	for (const label of known.labels) {
		if (!text.startsWith(label, at + 1)) continue;
		const after = text[at + 1 + label.length];
		if (after !== undefined && WORD.test(after)) continue;
		return { kind: "mention", text: `@${label}`, known: known.byLabel.get(label)! };
	}
	return undefined;
}

/** A character of a word: a letter, a digit or `_`, in any script. */
const WORD = /[\p{L}\p{N}_]/u;

/** The path starting at `at` in text, its sentence's closing marks left out, if it is one. */
function pathAt(text: string, at: number): Run | undefined {
	const run = PATH_RUN.exec(text.slice(at))?.[0].replace(TRAILING, "");
	if (run === undefined) return undefined;
	const path = pathOf(run);
	return path === undefined ? undefined : { kind: "path", text: run, path, label: labelOf(run, path) };
}

/** What a code span names: a known mention by its label (with or without its `@`), or a path; else nothing. */
export function codeMention(
	code: string,
	labels: KnownLabels,
):
	| { readonly kind: "mention"; readonly known: Known }
	| { readonly kind: "path"; readonly path: string; readonly label: string }
	| undefined {
	const known = labels.byLabel.get(code) ?? (code.startsWith("@") ? labels.byLabel.get(code.slice(1)) : undefined);
	if (known !== undefined) return { kind: "mention", known };
	const path = pathOf(code);
	return path === undefined ? undefined : { kind: "path", path, label: labelOf(code, path) };
}

/** A path's chip's label: as written, but a `file://` address as its path (the scheme says nothing to a reader). */
export function labelOf(written: string, path: string): string {
	return written.startsWith("file://") ? path : written;
}

/** A scheme before a colon (`https:`, `mailto:`): an address, not a path (`file:` is read first). */
const SCHEME = /^[a-z][a-z0-9+.-]*:/i;

/** A line or a range after a path: `:12`, `:12:3`, `:12-20`, `#L12`, `#L12-L20`. */
const LINE = /(?::\d+(?:[:-]\d+)?|#L\d+(?:-L?\d+)?)$/;

/** What no path an agent writes holds: a space, a quote, a bracket, a glob or a pipe (code, not a path). */
const NOT_PATH = /[\s"'`<>()[\]{}*?|$;]/;

/** A file's name alone: a name, a dot and an extension starting with a letter (`deploy.md`, `.env.local`). */
const FILE_NAME = /^\.?[\p{L}\p{N}_-][\p{L}\p{N}_.-]*\.\p{L}[\p{L}\p{N}]{0,9}$/u;

/** A dotfile's name alone (`.gitignore`). */
const DOT_FILE = /^\.[\p{L}\p{N}_-][\p{L}\p{N}_.-]*$/u;

/** A Windows drive's full path (`C:\…`, `C:/…`): a path, though it starts like an address's scheme. */
const DRIVE_PATH = /^[A-Za-z]:[\\/]/;

/**
 * `written` as a path, its `file://` scheme and a line after it left out: full (`/…`, a Windows drive's `C:\…`; a root
 * alone only as a `file:` URL), from
 * home (`~`, `~/…`, `~\…`), relative with a separator in it (`/`, or Windows' `\`), or a file's name alone;
 * `undefined` for anything else (code, an address, a word).
 */
export function pathOf(written: string): string | undefined {
	if (written.length === 0 || written.length > PATH_MAX || NOT_PATH.test(written)) return undefined;
	const url = written.startsWith("file://");
	const path = url ? fileAddress(written) : !DRIVE_PATH.test(written) && SCHEME.test(written) ? undefined : written;
	if (path === undefined) return undefined;
	const bare = path.replace(LINE, "");
	if (bare === "~" || bare.startsWith("~/") || bare.startsWith("~\\")) return bare;
	// Another person's home (`~anna/`) only the machine's shell knows; `//` and `\\` start a network share.
	if (bare.startsWith("~") || bare.startsWith("//") || bare.startsWith("\\\\")) return undefined;
	// A root alone is a path only as a `file:` URL (`file:///C:/`): in prose a lone `/` or `C:\` names nothing.
	if (isFullPath(bare)) return url || /[\\/]./.test(bare) ? bare : undefined;
	// A `\` first is an escape in code (`\n`, `\d`), never a relative path's.
	if (/[\\/]/.test(bare) && !bare.startsWith("\\")) return /[\p{L}\p{N}]/u.test(bare) ? bare : undefined;
	return FILE_NAME.test(bare) || DOT_FILE.test(bare) ? bare : undefined;
}

/** The longest path a mention names (`FileSubject`'s bound). */
const PATH_MAX = 4_096;

/** A `file://` address's full path, decoded; `undefined` for a malformed one or one of another host. */
function fileAddress(address: string): string | undefined {
	const url = URL.parse(address);
	if (url === null || (url.host !== "" && url.host !== "localhost")) return undefined;
	try {
		return fileUrlPath(url);
	} catch {
		return undefined;
	}
}
