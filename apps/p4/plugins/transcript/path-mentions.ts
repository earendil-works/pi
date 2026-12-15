// The paths a shown conversation's answers write and its calls act on (`ToolCard.file`), read as mentions (target §18,
// "An answer's mentions").
// The reader is rendered once per shown conversation, so what it holds to read is held once, never per path. Answers
// are kept by path and each chip follows its own path alone, so an answer arriving draws one chip, never a whole
// answer.
// A new `read` (the conversation moved) asks every followed path again; a failed ask keeps nothing, so the next
// follower asks again.

import type { JsonValue } from "@earendil-works/p4/v1";
import type { MentionTypeName } from "@earendil-works/p4/v1/mentions";
import type { PathRead } from "@earendil-works/p4/v1/web/mentions";
import { createContext, use, useCallback, useSyncExternalStore } from "react";

/** What a path names: a mention's type and subject, and how its chip is labelled from the words that wrote it. */
export type PathFound = {
	readonly type: MentionTypeName;
	readonly subject: JsonValue;
	readonly label: (written: string) => string;
};

/** A type's reader: its name and its `read`. */
export type Reader = { readonly type: MentionTypeName; readonly read: PathRead<JsonValue> };

/** What is known of a path: being asked, what it names, or nothing. */
type Answer =
	| { readonly kind: "asking" }
	| { readonly kind: "found"; readonly found: PathFound }
	| { readonly kind: "names-nothing" };

const ASKING: Answer = { kind: "asking" };

const NOTHING: Answer = { kind: "names-nothing" };

/** A shown conversation's paths read as mentions (see the file's head). */
export class PathMentions {
	#reader: Reader | undefined;
	readonly #answers = new Map<string, Answer>();
	readonly #followers = new Map<string, Set<() => void>>();

	/** What `path` names, once read: its type and subject; `undefined` while it is asked, and when it names nothing. */
	found(path: string): PathFound | undefined {
		const answer = this.#answers.get(path);
		return answer?.kind === "found" ? answer.found : undefined;
	}

	/** Calls `changed` when what `path` names changes, until the returned function is called; asks for it if unknown. */
	follow(path: string, changed: () => void): () => void {
		let followers = this.#followers.get(path);
		if (followers === undefined) {
			followers = new Set();
			this.#followers.set(path, followers);
		}
		followers.add(changed);
		this.#ask(path);
		const kept = followers;
		return () => {
			kept.delete(changed);
			if (kept.size === 0) this.#followers.delete(path);
		};
	}

	/** Takes the reader now (`undefined`: none can read): every answer dropped, every followed path asked again. */
	setReader(reader: Reader | undefined): void {
		this.#reader = reader;
		const had = [...this.#answers.keys()];
		this.#answers.clear();
		for (const path of this.#followers.keys()) this.#ask(path);
		for (const path of had) this.#tell(path);
	}

	/** Asks the reader for `path` unless it is known or asked already. */
	#ask(path: string): void {
		const reader = this.#reader;
		if (reader === undefined || this.#answers.has(path)) return;
		this.#answers.set(path, ASKING);
		reader.read(path).then(
			(named) => {
				// An answer of a reader replaced meanwhile is not this one's.
				if (this.#reader !== reader) return;
				this.#answers.set(
					path,
					named === undefined
						? NOTHING
						: { kind: "found", found: { type: reader.type, subject: named.subject, label: named.label } },
				);
				this.#tell(path);
			},
			() => {
				if (this.#reader === reader) this.#answers.delete(path);
			},
		);
	}

	/** Tells `path`'s followers that what it names changed. */
	#tell(path: string): void {
		for (const changed of this.#followers.get(path) ?? []) changed();
	}
}

/** A shown conversation's paths; none outside a transcript (an answer's paths stay as written). */
export const PathMentionsContext = createContext<PathMentions | undefined>(undefined);

/**
 * What `path` names in the shown conversation around the caller (`PathMentionsContext`), followed: `undefined` while it
 * is read, where it names nothing, and outside a transcript.
 */
export function usePathFound(path: string): PathFound | undefined {
	const paths = use(PathMentionsContext);
	const follow = useCallback(
		(changed: () => void) => (paths === undefined ? NOT_FOLLOWED : paths.follow(path, changed)),
		[paths, path],
	);
	return useSyncExternalStore(follow, () => paths?.found(path));
}

/** The end of no following. */
const NOT_FOLLOWED = () => {};
