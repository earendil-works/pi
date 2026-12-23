// A person's unsent message (words and chips) per draft key, with the composer's notices about it.
// The words are a stored page slot (`DraftWords`): a reload of this plugin finds them, two composers of one draft (one
// transcript in two panes) show one value, kept in browser storage per person and device and given up last when storage
// is full (`evict: "last"`: the person's own words outlast every layout and width); what storage couldn't keep is said
// (`unsaved`). Every change is written at once: a 400 KB draft (a 5,000-line paste) takes 1 ms to write, 2 ms with the
// CPU four times slower, well inside a frame, so no write is deferred and none is lost when the page goes.
//
// An upload's chip is never stored (a page load ends the upload): while a draft has one, the draft as the composer
// holds it is page state beside the stored words. A send refused after its composer went (a reload, a closed pane)
// still comes back into the draft, before what was written since; refused sends come back in the order they were sent,
// also when answered out of order or with an edit between them. The ids of what was shared into the phone app and is
// among the words are kept with them, in the one record (`StoredDraft`). A send not yet answered lives only in this page's
// memory: a page closed or loaded before it was answered loses it.

import {
	arr,
	checkValue,
	type Host,
	obj,
	type PersonId,
	type SessionId,
	type Static,
	str,
	unknown,
} from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { type SlotHandle, slotOf, useHost } from "@earendil-works/pi-roam/v1/web";
import { isUpload, Message } from "./chips.tsx";
import { transcriptWeb } from "./web-plugin.ts";

/** A draft as the composer shows it. */
export type Draft = {
	readonly value: Message;
	/** The last write to browser storage failed (refused, or full): the draft lasts only as long as the page. */
	readonly unsaved: boolean;
	/** Why the last send or stop failed, until it is closed or the next send. */
	readonly failure: string | undefined;
};

/** One draft's store (see `Draft`), for `useSyncExternalStore`. */
export type DraftStore = {
	readonly read: () => Draft;
	/** Whether what was stored of the draft can be read: until then an edit no person made would overwrite it. */
	readonly ready: () => boolean;
	readonly subscribe: (changed: () => void) => () => void;
	readonly edit: (value: Message) => void;
	/** Whether the draft has the words of the share `id` (`takeShare`), also after a page load that kept them. */
	readonly hasShare: (id: string) => boolean;
	/** Runs `insert`, which edits the words of the share `id` into the draft: written with its id, until they go. */
	readonly takeShare: (id: string, insert: () => void) => void;
	/** After a send: empties the draft and clears the failure; answers the send's number, for `refused`. */
	readonly sent: () => number;
	/**
	 * A send of another composer handed into this draft (a new-session screen's first message): answers its number
	 * among this draft's sends, for `refused` and `returned`, the draft left as it is.
	 */
	readonly handedIn: () => number;
	/**
	 * A send refused for `reason`: puts `message` back before the current draft, on a line of its own, among the
	 * refused sends still whole at its start in the order they were sent (`send`: the number `sent` answered).
	 */
	readonly refused: (message: Message, reason: string, send: number) => void;
	/**
	 * A send that couldn't go (one of its uploads failed): puts `message` back as a refused send of number `send` (in
	 * the order sent among the others put back), with no failure (the uploads' notice says why) and no focus request.
	 */
	readonly returned: (message: Message, send: number) => void;
	/**
	 * A queued message taken back to edit: puts `message` back before the current draft, before the sends put back,
	 * with no failure, and asks the composer showing the draft for the focus.
	 */
	readonly takenBack: (message: Message) => void;
	/**
	 * Gives the focus back to the composer showing the draft: a control of the transcript went with the focus on it (a
	 * compaction's Cancel).
	 */
	readonly returnFocus: () => void;
	/** Calls `focus` with why its composer is asked for the focus (`takenBack`, `returnFocus`); answers how to stop. */
	readonly onFocus: (focus: (why: FocusAsked) => void) => () => void;
	/** A stop or a withdrawal failed for `reason`. */
	readonly failed: (reason: string) => void;
	/** Closes the failure's notice. */
	readonly dismiss: () => void;
};

/** Why the composer showing a draft is asked for the focus: a message taken back into it, or the focus given back. */
export type FocusAsked = "taken-back" | "returned";

/** The draft key of `session`'s `conversation` in `SessionComposer`: where a queued message taken back goes. */
export function conversationDraft(session: SessionId, conversation: ConversationKey): string {
	return `${session}/${conversation}`;
}

/**
 * The store of `person`'s draft `draft` on this page: one per draft and running code; `undefined` while `person` isn't
 * known.
 */
export function useDraftStore(person: PersonId, draft: string): DraftStore;
export function useDraftStore(person: PersonId | undefined, draft: string): DraftStore | undefined;
export function useDraftStore(person: PersonId | undefined, draft: string): DraftStore | undefined {
	const host = useHost();
	return person === undefined ? undefined : draftStoreOf(host, person, draft);
}

/** `person`'s draft `draft` on `host` (see `DraftStore`): one store per draft and running code. */
export function draftStoreOf(host: Host, person: PersonId, draft: string): DraftStore {
	// A person's id (a UUID) holds no `:`; the draft's key, the placing view's text, comes last.
	const part = `${person}:${draft}`;
	const words = slotOf(host, DraftWords, part);
	let store = stores.get(words);
	if (store === undefined) {
		store = draftStore(words, slotOf(host, Drafts, part));
		stores.set(words, store);
	}
	return store;
}

const EMPTY: Message = [];

/**
 * Every draft's words (its upload chips left out), by person and draft key: stored per person and device, given up last
 * on a full storage. A record read back goes through the chips' schema (a trust boundary: another version's shape is
 * dropped), an old record's upload chips left out.
 */
const DraftWords = transcriptWeb.pageSlot<StoredDraft>("draft", {
	initial: EMPTY,
	stored: { version: 1, parse: storedDraftOf, evict: "last" },
});

/**
 * A draft's record: its words, and with words shared into the phone app the ids of those shares, in one value, so
 * neither is written or evicted without the other. The words alone are the format every draft had before (told apart
 * by the array: a tag would change it).
 */
type StoredDraft = Message | { readonly words: Message; readonly shares: readonly string[] };

/** A draft's state beside its stored words, page state only. */
type DraftState = {
	/**
	 * The draft as the composer holds it while it has upload chips (`undefined`: none, the words are the draft): the
	 * chips are never stored (a page load ends their uploads), so the stored words leave them out.
	 */
	readonly live: Message | undefined;
	/** The last write of the words: storage refused it, or couldn't fit it. */
	readonly unsaved: boolean;
	/** Why the last send or stop failed, until it is closed or the next send. */
	readonly failure: string | undefined;
	/** What was put back since the last send (refused sends, messages taken back), in the order sent: the start. */
	readonly restored: readonly Restored[];
	/** How many sends were made: the next send's number is one more. */
	readonly sends: number;
};

/** A draft's state before its first change. */
const FRESH: DraftState = { live: undefined, unsaved: false, failure: undefined, restored: [], sends: 0 };

/** Every draft's state beside its words (see `DraftState`), by person and draft key. */
const Drafts = transcriptWeb.pageSlot<DraftState>("drafts", { initial: FRESH });

/**
 * The stores of the running code, by the words' slot part: made again by new code after a reload of the plugin, over
 * the data the slots kept.
 */
const stores = new WeakMap<SlotHandle<StoredDraft>, DraftStore>();

/** A refused send or a message taken back, put back: its send's number (0: taken back) and its message. */
type Restored = { readonly send: number; readonly message: Message };

/**
 * A draft's store over its words' slot part `words` and its state's `state`. The draft read is one object while neither
 * changes (what `useSyncExternalStore` compares); the focus requests (a message taken back, the focus given back) are
 * the running code's own, no data.
 */
function draftStore(words: SlotHandle<StoredDraft>, state: SlotHandle<DraftState>): DraftStore {
	const focusers = new Set<(why: FocusAsked) => void>();
	/** The share whose words the edit under way brings (`takeShare`). */
	let taking: string | undefined;
	let shown: { readonly words: StoredDraft; readonly state: DraftState; readonly draft: Draft } | undefined;
	const read = (): Draft => {
		const stored = words.read();
		const now = state.read();
		if (shown?.words === stored && shown.state === now) return shown.draft;
		const draft: Draft = { value: now.live ?? wordsIn(stored), unsaved: now.unsaved, failure: now.failure };
		shown = { words: stored, state: now, draft };
		return draft;
	};
	const current = () => ({ ...state.read(), value: read().value });
	const change = (next: Partial<DraftState>) => state.set({ ...state.read(), ...next });
	/**
	 * Writes `value` as the draft: its words without upload chips stored (none left, or only the spaces the editor puts
	 * beside a chip: the record removed), the draft itself kept in page state while it has chips, and `next` with whether
	 * storage kept the words.
	 */
	const write = (value: Message, next?: Partial<DraftState>) => {
		const stored = value.some(isUpload) ? value.filter((segment) => !isUpload(segment)) : value;
		const live = stored === value ? undefined : value;
		// With chips before or after, the draft shown changes first, so no reader (the editor) sees the new words with
		// the old chips, or the old words without them, between the two slots' changes.
		if (live !== undefined || state.read().live !== undefined) change({ live: value });
		let kept = true;
		if (stored.length === 0 || (live !== undefined && stored.every(isSpace))) words.remove();
		else {
			const known = sharesIn(words.read());
			const shares = taking === undefined ? known : [...known, taking];
			kept = words.set(shares.length === 0 ? stored : { words: stored, shares });
		}
		// An edit with no chips that storage kept as it kept the last one changes nothing else: one change a keystroke.
		const now = state.read();
		if (next === undefined && now.unsaved === !kept && now.live === live) return;
		change({ ...next, live, unsaved: !kept });
	};
	/**
	 * The draft with `message` put back at its start, among the messages put back still whole there in the order they
	 * were sent (`send`: the number `sent` answered; 0: taken back, before them all), and the messages put back now.
	 */
	const putBack = (message: Message, send: number): { readonly value: Message; readonly restored: Restored[] } => {
		const draft = current();
		// The messages put back before are kept in place while the draft still starts with them whole; an edit that
		// changed them made them the person's own text.
		const after = afterLines(draft.value, draft.restored);
		const restored = after === undefined ? [] : [...draft.restored];
		const rest = after ?? draft.value;
		const at = restored.findIndex((each) => each.send > send);
		restored.splice(at === -1 ? restored.length : at, 0, { send, message });
		return { value: restored.reduceRight((below, each) => lines(each.message, below), rest), restored };
	};
	return {
		read,
		ready: words.ready,
		subscribe: (changed) => {
			const stopWords = words.subscribe(changed);
			const stopState = state.subscribe(changed);
			return () => {
				stopWords();
				stopState();
			};
		},
		edit: (value) => {
			if (value !== read().value) write(value);
		},
		hasShare: (id) => sharesIn(words.read()).includes(id),
		takeShare: (id, insert) => {
			taking = id;
			try {
				insert();
			} finally {
				taking = undefined;
			}
		},
		sent: () => {
			const sends = current().sends + 1;
			write(EMPTY, { failure: undefined, restored: [], sends });
			return sends;
		},
		handedIn: () => {
			const sends = state.read().sends + 1;
			change({ sends });
			return sends;
		},
		refused: (message, reason, send) => {
			const { value, restored } = putBack(message, send);
			write(value, { restored, failure: reason });
		},
		returned: (message, send) => {
			const { value, restored } = putBack(message, send);
			write(value, { restored });
		},
		takenBack: (message) => {
			const { value, restored } = putBack(message, 0);
			write(value, { restored });
			for (const focus of focusers) focus("taken-back");
		},
		returnFocus: () => {
			for (const focus of focusers) focus("returned");
		},
		onFocus: (focus) => {
			focusers.add(focus);
			return () => {
				focusers.delete(focus);
			};
		},
		failed: (reason) => change({ failure: reason }),
		dismiss: () => {
			if (state.read().failure !== undefined) change({ failure: undefined });
		},
	};
}

/** `first` and `second` on lines of their own (either may be empty). */
function lines(first: Message, second: Message): Message {
	if (first.length === 0) return second;
	// Adjacent words are not merged here: Elanor merges them when it shows the value.
	return second.length === 0 ? first : [...first, "\n", ...second];
}

/**
 * What follows `value`'s start when it is `restored`'s messages, each on a line of its own, else `undefined`. Words are
 * compared unit by unit (Elanor merges adjacent words), chips by identity (the editor keeps the objects it
 * was given).
 */
function afterLines(value: Message, restored: readonly Restored[]): Message | undefined {
	if (restored.length === 0) return value;
	let item = 0;
	let offset = 0;
	/** Whether `value` has `char` (one UTF-16 unit) at the cursor; moves past it if so. */
	const word = (char: string): boolean => {
		const at = value[item];
		if (typeof at !== "string" || at[offset] !== char) return false;
		offset++;
		if (offset === at.length) [item, offset] = [item + 1, 0];
		return true;
	};
	for (const [index, each] of restored.entries()) {
		if (index > 0 && !word("\n")) return undefined;
		for (const segment of each.message) {
			if (typeof segment !== "string") {
				if (offset > 0 || value[item] !== segment) return undefined;
				item++;
			} else {
				// UTF-16 units, as `word` reads them: a code point outside the BMP (an emoji) is two.
				for (let index = 0; index < segment.length; index++) if (!word(segment.charAt(index))) return undefined;
			}
		}
	}
	if (item === value.length) return EMPTY;
	if (!word("\n")) return undefined;
	if (offset === 0) return value.slice(item);
	// Inside a word: only a word moves the cursor within an item.
	return [(value[item] as string).slice(offset), ...value.slice(item + 1)];
}

/** The words of `stored`. */
function wordsIn(stored: StoredDraft): Message {
	return isWords(stored) ? stored : stored.words;
}

/** The ids of the shares among the words of `stored`. */
function sharesIn(stored: StoredDraft): readonly string[] {
	return isWords(stored) ? NO_SHARES : stored.shares;
}

const NO_SHARES: readonly string[] = [];

/** Whether `stored` is the words alone. */
function isWords(stored: StoredDraft): stored is Message {
	return Array.isArray(stored);
}

/** A stored draft with shares, its words unchecked: `wordsOf` reads them. */
const WithShares = obj({ words: unknown(), shares: arr(str()) });

/** A stored draft read back (a trust boundary: whatever any page wrote), its words by `wordsOf`; `undefined`: refused. */
function storedDraftOf(value: unknown): StoredDraft | undefined {
	if (checkValue(WithShares, value) !== undefined) return wordsOf(value);
	// Checked just now.
	const { words, shares } = value as Static<typeof WithShares>;
	const kept = wordsOf(words);
	return kept === undefined ? undefined : { words: kept, shares };
}

/**
 * A stored draft's words read back: the upload chips left out (a page load ended their uploads; the chips' schema knows
 * none), the rest through the chips' schema; `undefined`: refused.
 */
function wordsOf(value: unknown): Message | undefined {
	const kept = Array.isArray(value) ? value.filter((segment) => !isStoredUpload(segment)) : value;
	// Checked against the chips' schema just now.
	return checkValue(Message, kept) === undefined ? (kept as Message) : undefined;
}

/** Whether `segment` is words of spaces alone (the editor's beside an inserted chip): nothing to keep. */
function isSpace(segment: Message[number]): boolean {
	return typeof segment === "string" && segment.trim() === "";
}

/** Whether a stored segment is an upload's chip (a trust boundary: any value). */
function isStoredUpload(segment: unknown): boolean {
	return typeof segment === "object" && segment !== null && (segment as { kind?: unknown }).kind === "upload";
}
