// The paths a shown conversation's answers write and its calls act on (`ToolCard.file`), drawn as mentions (target §18,
// "An answer's mentions").
// A path is placed from its form alone (the reader's `place`: where it would be, asking nothing), so drawing a
// conversation full of paths asks no machine; only a press on a chip asks what the path names now (`check`), once per
// path: what it names then is the chip's from then on (the machine's spelling, a folder's label), and a path naming
// nothing stops being a chip. The reader is rendered once per shown conversation, so what it holds is held once, never
// per path; each chip follows its own path alone, so a check draws one chip, never a whole answer. A new reader (the
// conversation moved) forgets every check; a failed check keeps nothing, so the next press asks again.

import type { JsonValue } from "@earendil-works/p4/v1";
import type { MentionTypeName } from "@earendil-works/p4/v1/mentions";
import type { PathReading } from "@earendil-works/p4/v1/web/mentions";
import { createContext, use, useCallback, useSyncExternalStore } from "react";

/** What a path names: a mention's type and subject, and how its chip is labelled from the words that wrote it. */
export type PathFound = {
	readonly type: MentionTypeName;
	readonly subject: JsonValue;
	readonly label: (written: string) => string;
};

/** A type's reader: its name and its reading. */
export type Reader = { readonly type: MentionTypeName; readonly reading: PathReading<JsonValue> };

/**
 * What a chip shows of a path: placed (from its form), checked (what a press found it names), or missing (a press
 * found nothing there).
 */
export type PathShown =
	| { readonly kind: "placed"; readonly found: PathFound }
	| { readonly kind: "checked"; readonly found: PathFound }
	| { readonly kind: "missing" };

const MISSING: PathShown = { kind: "missing" };

/** A shown conversation's paths drawn as mentions (see the file's head). */
export class PathMentions {
	#reader: Reader | undefined;
	/** Each path's placing and check, kept while the reader stays: one placing per path, never one per draw. */
	readonly #shown = new Map<string, PathShown | null>();
	readonly #followers = new Map<string, Set<() => void>>();

	/** What `path`'s chip shows: placed, checked or missing; `undefined` where no reader places it. */
	shown(path: string): PathShown | undefined {
		const reader = this.#reader;
		if (reader === undefined) return undefined;
		let shown = this.#shown.get(path);
		if (shown === undefined) {
			const placed = reader.reading.place(path);
			shown = placed === undefined ? null : { kind: "placed", found: { type: reader.type, ...placed } };
			this.#shown.set(path, shown);
		}
		return shown ?? undefined;
	}

	/** Calls `changed` when what `path`'s chip shows changes, until the returned function is called. Asks nothing. */
	follow(path: string, changed: () => void): () => void {
		let followers = this.#followers.get(path);
		if (followers === undefined) {
			followers = new Set();
			this.#followers.set(path, followers);
		}
		followers.add(changed);
		const kept = followers;
		return () => {
			kept.delete(changed);
			if (kept.size === 0) this.#followers.delete(path);
		};
	}

	/**
	 * Asks what `path` names now (a press on its chip): what it names, kept as its chip's from then on, or `undefined`
	 * where it names nothing (its chip then shows it missing); rejects when it can't be asked now (nothing kept).
	 */
	async check(path: string): Promise<PathFound | undefined> {
		const known = this.shown(path);
		if (known?.kind === "checked") return known.found;
		const reader = this.#reader;
		if (reader === undefined) return undefined;
		const named = await reader.reading.check(path);
		// An answer of a reader replaced meanwhile is not this one's.
		if (this.#reader !== reader) return undefined;
		const found = named === undefined ? undefined : { type: reader.type, ...named };
		this.#shown.set(path, found === undefined ? MISSING : { kind: "checked", found });
		this.#tell(path);
		return found;
	}

	/** Takes the reader now (`undefined`: none places paths): every placing and check dropped, every chip drawn again. */
	setReader(reader: Reader | undefined): void {
		this.#reader = reader;
		const had = [...this.#shown.keys()];
		this.#shown.clear();
		for (const path of new Set([...had, ...this.#followers.keys()])) this.#tell(path);
	}

	/** Tells `path`'s followers that what its chip shows changed. */
	#tell(path: string): void {
		for (const changed of this.#followers.get(path) ?? []) changed();
	}
}

/** A shown conversation's paths; none outside a transcript (an answer's paths stay as written). */
export const PathMentionsContext = createContext<PathMentions | undefined>(undefined);

/**
 * What `path`'s chip shows in the shown conversation around the caller (`PathMentionsContext`), followed, and its
 * check; `undefined` where no reader places it and outside a transcript.
 */
export function usePathShown(
	path: string,
): { readonly shown: PathShown; readonly check: () => Promise<PathFound | undefined> } | undefined {
	const paths = use(PathMentionsContext);
	const follow = useCallback(
		(changed: () => void) => (paths === undefined ? NOT_FOLLOWED : paths.follow(path, changed)),
		[paths, path],
	);
	const shown = useSyncExternalStore(follow, () => paths?.shown(path));
	const check = useCallback(
		() => (paths === undefined ? Promise.resolve(undefined) : paths.check(path)),
		[paths, path],
	);
	return paths === undefined || shown === undefined ? undefined : { shown, check };
}

/**
 * What `path` names in the shown conversation around the caller, as its chip would open it (placed, or checked once
 * pressed), followed; `undefined` where it names nothing, where no reader places it and outside a transcript.
 */
export function usePathFound(path: string): PathFound | undefined {
	const shown = usePathShown(path)?.shown;
	return shown === undefined || shown.kind === "missing" ? undefined : shown.found;
}

/**
 * A chip's `check` (`MentionChipView`) from a path's: what it names now, labelled from `written` as its reader labels
 * it.
 */
export function checked(
	check: () => Promise<PathFound | undefined>,
	written: string,
): () => Promise<{ readonly subject: JsonValue; readonly label: string } | undefined> {
	return async () => {
		const found = await check();
		return found === undefined ? undefined : { subject: found.subject, label: found.label(written) };
	};
}

/** The end of no following. */
const NOT_FOLLOWED = () => {};
