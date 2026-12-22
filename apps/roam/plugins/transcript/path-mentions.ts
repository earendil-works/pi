// The paths a shown conversation's answers write and its calls act on (`ToolCard.file`), drawn as mentions (target §18,
// "An answer's mentions").
// A path is placed from its form alone (the reader's `place`: where it would be, asking nothing), so drawing a
// conversation full of paths asks no machine; only a press on a chip asks what the path names now (`check`): the path
// itself or the one entry a search found ending in it is the chip's from then on (the machine's spelling, a folder's
// label); several to choose from, or none, are the press's answer alone, kept nowhere, so the next press asks again
// (the file may be there by then). The reader is rendered once per shown conversation, so what it holds is held once,
// never per path; each chip follows its own path alone, so a check draws one chip, never a whole answer. A new reader
// (the conversation moved) forgets every check; a failed check keeps nothing. A relative path is written with the
// folders its answer names near it (`WrittenPath`): a press tries it in each where it names nothing where it was placed,
// so the same words in two answers are two chips, each checked on its own.

import type { JsonValue } from "@earendil-works/pi-roam/v1";
import type { MentionTypeName } from "@earendil-works/pi-roam/v1/mentions";
import type { PathReading, PathSubject } from "@earendil-works/pi-roam/v1/web/mentions";
import { createContext, use, useCallback, useMemo, useSyncExternalStore } from "react";
import type { ChipCheck } from "./mention-chip.tsx";

/** What a path names: a mention's type and subject, and how its chip is labelled from the words that wrote it. */
export type PathFound = {
	readonly type: MentionTypeName;
	readonly subject: JsonValue;
	readonly label: (written: string) => string;
};

/** A type's reader: its name and its reading. */
export type Reader = { readonly type: MentionTypeName; readonly reading: PathReading<JsonValue> };

/** What a chip shows of a path: placed (from its form), or checked (what a press found it names). */
export type PathShown =
	| { readonly kind: "placed"; readonly found: PathFound }
	| { readonly kind: "checked"; readonly found: PathFound };

/**
 * What a press found: what the path names (`found`), several entries ending in it to choose from, each `shown` as its
 * path below where the search looked, or none (`searched`: where; `undefined`: nothing searched); `partial`: the search
 * was cut short.
 */
export type PathChecked =
	| { readonly kind: "found"; readonly found: PathFound }
	| {
			readonly kind: "several";
			readonly found: readonly (PathFound & { readonly shown: string })[];
			readonly partial: boolean;
	  }
	| { readonly kind: "none"; readonly searched: string | undefined; readonly partial: boolean };

/**
 * A path as an answer wrote it: the path, the folders the answer names near it (nearest first; none for a call's path)
 * and its key among the conversation's paths, built once (`writtenPath`).
 */
export type WrittenPath = { readonly path: string; readonly folders: readonly string[]; readonly key: string };

/** `path` written with `folders` near it (none: keyed by the path alone). */
export function writtenPath(path: string, folders: readonly string[] = NO_FOLDERS): WrittenPath {
	return { path, folders, key: folders.length === 0 ? path : [path, ...folders].join("\n") };
}

const NO_FOLDERS: readonly string[] = [];

/** A press's answer where nothing was searched (no reader, or one replaced meanwhile). */
const NOTHING_SEARCHED: PathChecked = { kind: "none", searched: undefined, partial: false };

/** A shown conversation's paths drawn as mentions (see the file's head). */
export class PathMentions {
	#reader: Reader | undefined;
	/** Each written path's placing and check by its key, kept while the reader stays: one placing each, never per draw. */
	readonly #shown = new Map<string, PathShown | null>();
	readonly #followers = new Map<string, Set<() => void>>();

	/** What `written`'s chip shows: placed, checked or missing; `undefined` where no reader places it. */
	shown(written: WrittenPath): PathShown | undefined {
		const reader = this.#reader;
		if (reader === undefined) return undefined;
		let shown = this.#shown.get(written.key);
		if (shown === undefined) {
			const placed = reader.reading.place(written.path);
			shown = placed === undefined ? null : { kind: "placed", found: { type: reader.type, ...placed } };
			this.#shown.set(written.key, shown);
		}
		return shown ?? undefined;
	}

	/** Calls `changed` when what `written`'s chip shows changes, until the returned function is called. Asks nothing. */
	follow(written: WrittenPath, changed: () => void): () => void {
		let followers = this.#followers.get(written.key);
		if (followers === undefined) {
			followers = new Set();
			this.#followers.set(written.key, followers);
		}
		followers.add(changed);
		const kept = followers;
		return () => {
			kept.delete(changed);
			if (kept.size === 0) this.#followers.delete(written.key);
		};
	}

	/**
	 * Asks what `written` names now (a press on its chip): what it names, kept as its chip's from then on; several or
	 * none, the press's answer alone; rejects when it can't be asked now (nothing kept).
	 */
	async check(written: WrittenPath): Promise<PathChecked> {
		const known = this.shown(written);
		if (known?.kind === "checked") return { kind: "found", found: known.found };
		const reader = this.#reader;
		if (reader === undefined) return NOTHING_SEARCHED;
		const named = await reader.reading.check(written.path, written.folders);
		// An answer of a reader replaced meanwhile is not this one's.
		if (this.#reader !== reader) return NOTHING_SEARCHED;
		const typed = (subject: PathSubject<JsonValue>): PathFound => ({ type: reader.type, ...subject });
		switch (named.kind) {
			case "found": {
				const found = typed(named);
				this.#shown.set(written.key, { kind: "checked", found });
				this.#tell(written.key);
				return { kind: "found", found };
			}
			case "several":
				return {
					kind: "several",
					found: named.found.map((each) => ({ ...typed(each), shown: each.shown })),
					partial: named.partial,
				};
			case "none":
				return named;
		}
	}

	/** Takes the reader now (`undefined`: none places paths): every placing and check dropped, every chip drawn again. */
	setReader(reader: Reader | undefined): void {
		this.#reader = reader;
		const had = [...this.#shown.keys()];
		this.#shown.clear();
		for (const key of new Set([...had, ...this.#followers.keys()])) this.#tell(key);
	}

	/** Tells the followers of the path keyed `key` that what its chip shows changed. */
	#tell(key: string): void {
		for (const changed of this.#followers.get(key) ?? []) changed();
	}
}

/** A shown conversation's paths; none outside a transcript (an answer's paths stay as written). */
export const PathMentionsContext = createContext<PathMentions | undefined>(undefined);

/**
 * What `path`'s chip shows in the shown conversation around the caller (`PathMentionsContext`), followed, and its
 * check; `folders`: the folders its answer names near it, nearest first (`foldersNear`; the same array while the
 * answer stays, or every draw keys it anew). `undefined` where no reader places it and outside a transcript.
 */
export function usePathShown(
	path: string,
	folders?: readonly string[],
): { readonly shown: PathShown; readonly check: () => Promise<PathChecked> } | undefined {
	const paths = use(PathMentionsContext);
	const written = useMemo(() => writtenPath(path, folders), [path, folders]);
	const follow = useCallback(
		(changed: () => void) => (paths === undefined ? NOT_FOLLOWED : paths.follow(written, changed)),
		[paths, written],
	);
	const shown = useSyncExternalStore(follow, () => paths?.shown(written));
	const check = useCallback(
		() => (paths === undefined ? Promise.resolve(NOTHING_SEARCHED) : paths.check(written)),
		[paths, written],
	);
	return paths === undefined || shown === undefined ? undefined : { shown, check };
}

/**
 * What `path` names in the shown conversation around the caller, as its chip would open it (placed, or checked once
 * pressed), followed; `undefined` where no reader places it and outside a transcript.
 */
export function usePathFound(path: string): PathFound | undefined {
	return usePathShown(path)?.shown.found;
}

/**
 * A chip's `check` (`MentionChipView`) from a path's: what it names now, labelled from `written` as its reader labels
 * it; several to choose from, each labelled alike; or none.
 */
export function checked(check: () => Promise<PathChecked>, written: string): () => Promise<ChipCheck> {
	return async () => {
		const answer = await check();
		switch (answer.kind) {
			case "found":
				return { kind: "open", subject: answer.found.subject, label: answer.found.label(written) };
			case "several":
				return {
					kind: "pick",
					choices: answer.found.map((each) => ({
						subject: each.subject,
						label: each.label(each.shown),
						shown: each.shown,
					})),
					partial: answer.partial,
				};
			case "none":
				return { kind: "none", written, searched: answer.searched, partial: answer.partial };
		}
	};
}

/** The end of no following. */
const NOT_FOLLOWED = () => {};
