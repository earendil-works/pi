// Which mention item the text after a trigger names, so the composer can make it a chip without a pick
// (`suggestions.tsx`): a space typed after the text, or a send while the text is still there. Every mention item a
// trigger's sources reported while it was typed counts (`Seen`), not only the current query's: typing a path faster
// than the folder's answer still names what an earlier step listed (`@pi/age` reported `agent/`, so `@pi/agent` names
// it). A text names an item when it is the item's label or its `typed` text, exactly; else, for a folder (a label
// ending in a slash), the same without that slash (`@pi/agent` for `agent/`). Two items named by one text name none:
// nothing is guessed. Pure.

import type { Message, MessageChip } from "./chips.tsx";

/** What an item is named by: its key (what it names), its label and the text typed for it, where that differs. */
export type Naming = { readonly key: string; readonly label: string; readonly typed?: string | undefined };

/**
 * The items seen, by the texts that name them: exactly (`exact`), and a folder's without its slash (`folder`); `null`
 * where two items share the text.
 */
export type Seen<T extends Naming> = {
	readonly exact: ReadonlyMap<string, T | null>;
	readonly folder: ReadonlyMap<string, T | null>;
};

/** No item seen yet. */
export function noneSeen<T extends Naming>(): Seen<T> {
	return { exact: new Map(), folder: new Map() };
}

/** `seen` with `items` added; the same object when they add nothing new. */
export function seenWith<T extends Naming>(seen: Seen<T>, items: readonly T[]): Seen<T> {
	let exact: Map<string, T | null> | undefined;
	let folder: Map<string, T | null> | undefined;
	for (const item of items) {
		for (const text of [item.label, item.typed]) {
			if (text === undefined) continue;
			if (adds(exact ?? seen.exact, text, item)) exact = put(exact ?? new Map(seen.exact), text, item);
			if (!text.endsWith("/") || text.length === 1) continue;
			const bare = text.slice(0, -1);
			if (adds(folder ?? seen.folder, bare, item)) folder = put(folder ?? new Map(seen.folder), bare, item);
		}
	}
	return exact === undefined && folder === undefined
		? seen
		: { exact: exact ?? seen.exact, folder: folder ?? seen.folder };
}

/** Whether `item` named by `text` changes `map`: a new text, or a second item for it. */
function adds<T extends Naming>(map: ReadonlyMap<string, T | null>, text: string, item: T): boolean {
	const known = map.get(text);
	return known === undefined || (known !== null && known.key !== item.key);
}

/** `map` with `item` named by `text`: the item, or `null` once another one is. */
function put<T extends Naming>(map: Map<string, T | null>, text: string, item: T): Map<string, T | null> {
	const known = map.get(text);
	map.set(text, known === undefined || known?.key === item.key ? item : null);
	return map;
}

/** The one item `text` names in `seen`: by its label or typed text first, else a folder's without its slash. */
export function namedBy<T extends Naming>(seen: Seen<T>, text: string): T | undefined {
	const exact = seen.exact.get(text);
	if (exact !== undefined) return exact ?? undefined;
	return seen.folder.get(text) ?? undefined;
}

/**
 * The item `query` names once a space was typed after its text, unless an item seen goes on past the space (`@Anna`
 * stays text while "Anna Smith" was reported): the query holds spaces for such names.
 */
export function namedAtSpace<T extends Naming>(seen: Seen<T>, query: string): T | undefined {
	if (!query.endsWith(" ")) return undefined;
	const text = query.slice(0, -1);
	if (text === "" || text.endsWith(" ")) return undefined;
	for (const label of seen.exact.keys()) if (label.startsWith(`${text} `)) return undefined;
	return namedBy(seen, text);
}

/** Where a trigger's text is in a message (Elanor's offsets: a chip counts one) and what it says there. */
export type TriggerText = { readonly start: number; readonly end: number; readonly text: string };

/**
 * `value` with `chip` in place of the trigger's text at `at`; `undefined` where the value no longer says that text
 * there (it changed since).
 */
export function withChipAt(value: Message, at: TriggerText, chip: MessageChip): Message | undefined {
	const segments: (string | MessageChip)[] = [];
	let offset = 0;
	let placed = false;
	for (const segment of value) {
		if (typeof segment !== "string") {
			segments.push(segment);
			offset += 1;
			continue;
		}
		const end = offset + segment.length;
		if (!placed && at.start >= offset && at.end <= end) {
			const from = at.start - offset;
			const to = at.end - offset;
			if (segment.slice(from, to) !== at.text) return undefined;
			if (from > 0) segments.push(segment.slice(0, from));
			segments.push(chip);
			if (to < segment.length) segments.push(segment.slice(to));
			placed = true;
		} else segments.push(segment);
		offset = end;
	}
	return placed ? segments : undefined;
}
