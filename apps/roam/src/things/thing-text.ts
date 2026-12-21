// A shared text per thing (target §4, "A text per thing"): text several people and agents edit at once, each seeing
// the others' text and cursors live. A kind spreads the members `<plugin>Plugin.text(short)` gives into its contract
// (`text`, `textOpen`, `textEdit`, `textSelect`, `textCursors` for `short` "text"); `<plugin>Plugin.textServer`
// declares the text's owner, one `local` per thing, served by `thingServer`'s `texts`; `ThingText.at` in the kind's
// factory gives the members' implementations and the server's own writers (agents' replacements, a whole new text).
// A thing has one text per key: `""` its own, any other one of many (a board's text items), each its own owner.
//
// The owner keeps no copy of the text: each step (a client's open, a batch, a server edit, a fold, a leave) runs in
// its source's transaction on the state as committed (`text-source.ts`), so a row is published to every client and
// persisted in one commit, in the order the owner took them. Clients follow the source's log window and read a
// snapshot once (`textOpen`); their batches (`textEdit`) carry the lineage they were made on, their client's number
// (a member of the text, given to the caller at its open, its caller kept with it) and their sequence. The owner takes
// a member's batches in order, each once: a batch it took already (a retry whose answer was lost) changes nothing,
// whatever happened since (a checkpoint, a fold, a restart), and every batch taken is a row, the client's evidence.
// The mutations' rules: `text-mutations.ts`; the client's: `text-client.ts`.

import {
	arr,
	bool,
	type Ctx,
	callerKeyOf,
	type EventMember,
	event,
	type FacetHost,
	type Implementation,
	int,
	invalid,
	lit,
	method,
	nul,
	nullable,
	obj,
	opt,
	type PiRoamPrincipal,
	type Self,
	SessionId,
	type Static,
	str,
	ThingId,
	tuple,
	union,
	uuidv7,
	type Watchable,
} from "@earendil-works/pi-roam/v1";
import type { DocumentDefiner, Local } from "../api/v1/shared/plugin.ts";
import type { Caller } from "./contract.ts";
import type { IdOf, ThingKind } from "./kind.ts";
import type { Deleted } from "./lifecycle.ts";
import { messages } from "./messages.ts";
import { placeOf, TextAnchor, TextQuote } from "./text-anchor.ts";
import { foldDue, foldStep, foldWatch } from "./text-fold.ts";
import {
	applyBatch,
	BatchSeq,
	ClientNumber,
	joined,
	type LogState,
	left,
	type OwnerState,
	snapshotOf,
	TextLog,
	TextOpened,
	take,
} from "./text-log.ts";
import {
	applyMutation,
	changeOf,
	deleteOf,
	type Mutation,
	Mutation as MutationSchema,
	splitsPair,
	type TextState,
} from "./text-mutations.ts";
import {
	defineTextStore,
	documentSource,
	type SourceArgs,
	serveTextStore,
	storedAs,
	type TextSource,
	type TextStep,
	type TextStoreOwner,
	textStoreHandle,
} from "./text-source.ts";

/** A selection as ids: its anchor's and its head's cursors (`text-client.ts`'s `CursorIds`), the bunch `null` at 0. */
export const TextSelection = tuple([nullable(str()), int({ min: 0 }), nullable(str()), int({ min: 0 })]);

/** A selection as ids (see `TextSelection`). */
export type TextSelection = Static<typeof TextSelection>;

/** Where a cursor is: its client's number, its selection (`null`: gone), and the lineage its ids are of. */
const CursorPlace = {
	client: ClientNumber,
	selection: nullable(TextSelection),
	/** The lineage its ids are of: ids name characters within one lineage only (`text-fold.ts`). */
	lineage: str(),
};

/** A person's cursor: their name. */
const PersonCursor = { kind: lit("person"), name: str() };

/**
 * A session's agents' cursor: their session, which each page names as its reader may see it (target §8, "Hidden
 * names": its name only to a reader present in the session). Shown for a moment after an edit (`AGENT_CURSOR_MS`).
 */
const AgentCursor = { kind: lit("agent"), session: SessionId };

/** Someone's cursor on a text: a person's or an agent's (see `PersonCursor`, `AgentCursor`), and where it is. */
export const TextCursor = union([obj({ ...PersonCursor, ...CursorPlace }), obj({ ...AgentCursor, ...CursorPlace })]);

/** Someone's cursor (see `TextCursor`). */
export type TextCursor = Static<typeof TextCursor>;

/** Whose a cursor is: a person (by name) or a session's agents (by session). */
const CursorOwner = union([obj(PersonCursor), obj(AgentCursor)]);

/** Whose a cursor is (see `CursorOwner`). */
export type CursorOwner = Static<typeof CursorOwner>;

/** `textOpen`'s arguments: a client reopening (behind the window, after a fold or a restart) names its number. */
export const TextOpenArgs = obj({ client: opt(ClientNumber) });

/** `textEdit`'s arguments: a batch, made on `lineage` by client `client`, its `seq`th. */
export const TextEditArgs = obj({
	lineage: str(),
	client: ClientNumber,
	seq: BatchSeq,
	mutations: arr(MutationSchema, { min: 1 }),
});

/** `textEdit`'s arguments (see `TextEditArgs`). */
export type TextEditArgs = Static<typeof TextEditArgs>;

/**
 * What a batch came to: applied (taken, now or before: the client goes by its own row), or declined, a resync to do
 * first (the text has another lineage now, or the client is no member of the caller's): the owner took nothing of it.
 */
export const TextEdited = union([obj({ kind: lit("applied") }), obj({ kind: lit("resync") })]);

/** What a batch came to (see `TextEdited`). */
export type TextEdited = Static<typeof TextEdited>;

/** `textSelect`'s arguments: client `client`'s selection on `lineage`, `null` once it leaves. */
export const TextSelectArgs = obj({ lineage: str(), client: ClientNumber, selection: nullable(TextSelection) });

/** An exact replacement in the text now: `old` occurs in it exactly once. */
export const TextReplacement = obj({ old: str({ min: 1 }), new: str() });

/** An exact replacement (see `TextReplacement`). */
export type TextReplacement = Static<typeof TextReplacement>;

/** The members a kind spreads into its contract for a text named `S` (see `textMembers`). */
export type TextMembers<S extends string> = {
	/** `<plugin>.<S>`: the owner's name, and its store's (`-store`, `-log`, `-snapshot`). */
	readonly name: string;
	readonly short: S;
	readonly state: { readonly [K in S]: typeof TextLog };
	readonly methods: {
		readonly [K in `${S}Open`]: ReturnType<typeof method<typeof TextOpenArgs, typeof TextOpened>>;
	} & {
		readonly [K in `${S}Edit`]: ReturnType<typeof method<typeof TextEditArgs, typeof TextEdited>>;
	} & { readonly [K in `${S}Select`]: ReturnType<typeof method<typeof TextSelectArgs, ReturnType<typeof nul>>> };
	readonly events: { readonly [K in `${S}Cursors`]: typeof TextCursor };
	/** What reading takes: the log, a snapshot, showing one's own cursor and seeing the others'. */
	readonly reads: readonly [S, `${S}Open`, `${S}Select`, `${S}Cursors`];
	/** What writing adds: edits. */
	readonly writes: readonly [`${S}Edit`];
};

/** The members of a text named `short`, its owner named `name` (`<plugin>Plugin.text`). */
export function textMembers<const S extends string>(name: string, short: S): TextMembers<S> {
	// Keys made of `short` are the mapped types' keys: TypeScript can't follow a computed key to them.
	return {
		name,
		short,
		state: { [short]: TextLog } as TextMembers<S>["state"],
		methods: {
			[`${short}Open`]: method(TextOpenArgs, TextOpened),
			[`${short}Edit`]: method(TextEditArgs, TextEdited),
			[`${short}Select`]: method(TextSelectArgs, nul()),
		} as TextMembers<S>["methods"],
		events: { [`${short}Cursors`]: TextCursor } as TextMembers<S>["events"],
		reads: [short, `${short}Open`, `${short}Select`, `${short}Cursors`],
		writes: [`${short}Edit`],
	};
}

/** What `<plugin>Plugin.textServer` takes, for `K`'s things. */
export type ThingTextOptions<K extends ThingKind = ThingKind> = {
	/** The thing's source (`text-source.ts`); by default `documentSource(store)`, the text kept in the base's store. */
	readonly source?: (args: SourceArgs<IdOf<K>>) => TextSource;
	/** The longest text in UTF-16 code units: a batch that would leave it longer is refused (`textTooLong`). */
	readonly maxLength?: number;
	/**
	 * Refuses a server edit (`replace`, `setText`) by throwing, given the text it would leave, before anything of it is
	 * written: a bound the text's own data has (a document's 2 MiB of UTF-8). O(n) once per server edit, never per
	 * person's batch (those `maxLength` bounds).
	 */
	readonly check?: (text: string) => void;
};

/** What a server edit committed: its row's counter, and the text it left (as that commit has it, whatever came since). */
export type TextWritten = { readonly counter: number; readonly text: string };

/** What a whole-text write takes: the text it started from, so only what changed since that goes in (three-way). */
export type SetTextOptions = { readonly base?: string };

/** A text's members as one kind object implements them, for a caller (`ThingText.at`'s `members`). */
export type TextImplementation<S extends string> = { readonly [K in S]: () => Watchable<TextLog> } & {
	readonly [K in `${S}Cursors`]: () => EventMember<TextCursor>;
} & {
	readonly [K in `${S}Open`]: (args: Static<typeof TextOpenArgs>, ctx: Ctx<PiRoamPrincipal>) => Promise<TextOpened>;
} & { readonly [K in `${S}Edit`]: (args: TextEditArgs, ctx: Ctx<PiRoamPrincipal>) => Promise<TextEdited> } & {
	readonly [K in `${S}Select`]: (args: Static<typeof TextSelectArgs>, ctx: Ctx<PiRoamPrincipal>) => Promise<null>;
};

/** A thing's text as one kind object holds it (`ThingText.at`). */
export type ThingTextAt<S extends string> = {
	/** The kind's text members for the caller: spread them into `implement`'s answer. */
	readonly members: TextImplementation<S>;
	/** The text now and its counter, read on the owner's line. */
	read(ctx: Ctx<PiRoamPrincipal>): Promise<TextWritten>;
	/**
	 * Applies `edits` in order to the text now, each `old` occurring exactly once in the text it applies to, as the
	 * server's own mutations (they merge with whoever types); answers what it committed. Refused, nothing written, when
	 * one doesn't apply (`textNotFound`, `textNotUnique`, `textSplitsCharacter`) or `check` refuses the text it leaves.
	 */
	replace(edits: readonly TextReplacement[], ctx: Ctx<PiRoamPrincipal>): Promise<TextWritten>;
	/**
	 * Makes the text `text`: without `base`, the one stretch where it differs from the text now (a whole-value write);
	 * with `base`, the text `text` was made from, only what changed from `base` to `text`, mapped onto the text now, so
	 * what others wrote since `base` stays (a file changed on disk while people typed). Answers what it committed.
	 */
	setText(text: string, ctx: Ctx<PiRoamPrincipal>, options?: SetTextOptions): Promise<TextWritten>;
	/**
	 * What each of `anchors` names in the text now (its text and place, or `deleted`), read on the owner's line. Refused
	 * (`textMoved`) when one is of a lineage the text has left: the page finds it again (`TextSession.rangeOf`) first.
	 */
	quote(anchors: readonly TextAnchor[], ctx: Ctx<PiRoamPrincipal>): Promise<TextQuote[]>;
};

/** A shared text per thing of kind `K` (see the file's head). */
export type ThingText<K extends ThingKind, S extends string> = {
	readonly name: string;
	/**
	 * In a factory only: thing `thing`'s text for `caller`, its owner held while the object lives; with `key`, the
	 * thing's text of that key (a board's text item), each its own text, ids, members and cursors.
	 */
	at(self: Self<PiRoamPrincipal>, thing: IdOf<K>, caller: Caller, key?: string): ThingTextAt<S>;
	/**
	 * Gives thing `thing`'s text its first state, `text`, unless one is stored already (answers whether it did): for a
	 * kind's `making` hook, which runs before the thing exists, so the thing's text is `text` from its first read on
	 * (no read sees the seed or an empty text). Server code only; no row, no cursor.
	 */
	start(thing: IdOf<K>, text: string, ctx: Ctx<PiRoamPrincipal>, key?: string): Promise<boolean>;
	/**
	 * Retires thing `thing`'s text of `key` (its log and snapshot): the kind's call when what the key named goes (a
	 * thing's own text, key `""`, retires with the thing). Safe to repeat.
	 */
	retire(thing: IdOf<K>, key: string, ctx: Ctx<PiRoamPrincipal>): Promise<void>;
	/**
	 * Runs `fn` with thing `thing`'s text of `key` for `caller`'s server edits, from any call (`at` is the factory's):
	 * for a kind's method naming one of many texts (an agent's edit of a board's text item). The owner is held for
	 * `fn` alone.
	 */
	writing<T>(
		thing: IdOf<K>,
		key: string,
		caller: Caller,
		ctx: Ctx<PiRoamPrincipal>,
		fn: (text: Omit<ThingTextAt<S>, "members">) => Promise<T>,
	): Promise<T>;
	/** Its owner and store, for `thingServer` (`serveThingText`). */
	readonly "~owner": ThingTextOwner;
};

/** What `serveThingText` serves: the owner's contract, its store, its source, and its kind's name. */
export type ThingTextOwner = {
	readonly name: string;
	readonly kind: string;
	readonly Owner: TextOwnerContract;
	readonly store: TextStoreOwner;
	readonly source: (args: SourceArgs) => TextSource;
	readonly maxLength: number | undefined;
	readonly check: ((text: string) => void) | undefined;
};

/** A text of kind `K`'s things, of any name, as `thingServer`'s `texts` takes it. */
export type TextOf<K extends { readonly contract: unknown }> = {
	readonly "~owner": ThingTextOwner;
	at(self: Self<PiRoamPrincipal>, thing: never, caller: Caller): unknown;
} & { readonly "~kind"?: K };

/** The owner's contract: one per thing. */
export type TextOwnerContract = ReturnType<typeof makeOwner>;

/** Chord's definers `defineThingText` makes the owner and store with (`/v1` exports neither). */
type ThingTextDefiners = { readonly local: Local; readonly document: DocumentDefiner };

/** Declares the owner and store of text `members` of `Kind`'s things. */
export function defineThingText<K extends ThingKind, S extends string>(
	Kind: K,
	members: TextMembers<S>,
	{ source = ({ store }) => documentSource(store), maxLength, check }: ThingTextOptions<K>,
	definers: ThingTextDefiners,
): ThingText<K, S> {
	const Owner = makeOwner(members.name, definers.local);
	const store = defineTextStore(members.name, definers);
	const { short } = members;
	return {
		name: members.name,
		// The owner is served for this kind's things only (`thingServer` refuses another kind's), so its thing is `K`'s.
		"~owner": {
			name: members.name,
			kind: Kind.name,
			Owner,
			store,
			source: source as ThingTextOwner["source"],
			maxLength,
			check,
		},
		retire: async (thing, key, ctx) => {
			const kept = await ctx.get(store.Store, {});
			try {
				// Key `""`: the thing's own text alone (its keyed ones go with the thing, `deletedWithTexts`).
				await kept.retire({ thing, key }, ctx);
			} finally {
				kept.release();
			}
		},
		start: async (thing, text, ctx, key = "") => {
			const owner = await ctx.get(Owner, { thing, key });
			try {
				return await owner.start({ text }, ctx);
			} finally {
				owner.release();
			}
		},
		at: (self, thing, caller, key = "") => {
			const owner = self.get(Owner, { thing, key });
			// The caller's mark, made once for this object: the owner knows its members by it, never by the caller key.
			const marked = markOf(callerKeyOf(caller));
			// Whose a server edit's cursor is: an agent's shows where it wrote; a person's and the server's own none.
			const session = caller.kind === "agent" ? caller.session : null;
			// Keys made of `short` are the mapped type's: TypeScript can't follow a computed key to them.
			const implementation = {
				[short]: () => owner.log,
				[`${short}Cursors`]: () => owner.cursors,
				[`${short}Open`]: async (args: Static<typeof TextOpenArgs>, ctx: Ctx<PiRoamPrincipal>) =>
					owner.open({ ...args, mark: await marked }, ctx),
				[`${short}Edit`]: async (args: TextEditArgs, ctx: Ctx<PiRoamPrincipal>) =>
					owner.edit({ ...args, mark: await marked }, ctx),
				[`${short}Select`]: async (args: Static<typeof TextSelectArgs>, ctx: Ctx<PiRoamPrincipal>) =>
					owner.select({ ...args, mark: await marked, by: cursorOwnerOf(caller, ctx.principal) }, ctx),
			} as unknown as TextImplementation<S>;
			return {
				members: implementation,
				read: (ctx) => owner.read(ctx),
				quote: (anchors, ctx) => owner.quote({ anchors: [...anchors] }, ctx),
				replace: async (edits, ctx) => owner.replace({ edits: [...edits], mark: await marked, session }, ctx),
				setText: async (text, ctx, options = {}) =>
					owner.setText({ text, ...options, mark: await marked, session }, ctx),
			};
		},
		writing: async (thing, key, caller, ctx, fn) => {
			const owner = await ctx.get(Owner, { thing, key });
			const marked = markOf(callerKeyOf(caller));
			const session = caller.kind === "agent" ? caller.session : null;
			try {
				return await fn({
					read: (c) => owner.read(c),
					quote: (anchors, c) => owner.quote({ anchors: [...anchors] }, c),
					replace: async (edits, c) => owner.replace({ edits: [...edits], mark: await marked, session }, c),
					setText: async (text, c, options = {}) =>
						owner.setText({ text, ...options, mark: await marked, session }, c),
				});
			} finally {
				owner.release();
			}
		},
	};
}

/**
 * Whose `caller`'s cursor is: a person's by their name (a person's caller is the call's principal, which names them), a
 * session's agents' by the session; the server shows none.
 */
function cursorOwnerOf(caller: Caller, principal: PiRoamPrincipal | undefined): CursorOwner | null {
	if (caller.kind === "agent") return { kind: "agent", session: caller.session };
	if (caller.kind === "person" && principal?.kind === "person") return { kind: "person", name: principal.name };
	return null;
}

/**
 * Which of a thing's texts: `""` its own (the one text a kind declares per thing), else one of many (a board's text
 * items), each a text of its own under the thing.
 */
export const TextKey = str({ max: 200 });

/** What a server edit committed (see `TextWritten`). */
const Written = obj({ counter: int({ min: 0 }), text: str() });

function makeOwner(name: string, local: Local) {
	/** A caller's mark (`markOf`): who a member is. */
	const Mark = str({ min: 1 });
	/** The session of the agent whose server edit shows as its cursor; `null`: none shows. */
	const ShownSession = nullable(SessionId);
	return local(name, {
		// 2: `key`, one owner per text of a thing.
		version: 2,
		params: { thing: ThingId, key: TextKey },
		members: {
			/** The log window clients follow. */
			log: TextLog,
			/** The cursors clients show, each as its client last selected. */
			cursors: event(TextCursor),
			/** A snapshot of the text now, the caller's client number on it, and the last batch of that client taken. */
			open: method(obj({ mark: Mark, client: opt(ClientNumber) }), TextOpened),
			/** Applies a batch of the caller's client. */
			edit: method(
				obj({ mark: Mark, lineage: str(), client: ClientNumber, seq: BatchSeq, mutations: arr(MutationSchema) }),
				TextEdited,
			),
			/**
			 * Shows the caller's client's selection to the others (as `by`'s; `null`: shown to nobody); `null`: it leaves
			 * (nothing of it pending).
			 */
			select: method(
				obj({
					mark: Mark,
					by: nullable(CursorOwner),
					lineage: str(),
					client: ClientNumber,
					selection: nullable(TextSelection),
				}),
				nul(),
			),
			/** Gives a text nothing was stored for its first state (see `ThingText.start`); answers whether it did. */
			start: method(obj({ text: str() }), bool()),
			/** The text now and its counter. */
			read: method(undefined, Written),
			/** What each anchor names in the text now; refused for an anchor of a lineage the text has left. */
			quote: method(obj({ anchors: arr(TextAnchor) }), arr(TextQuote)),
			/** The server's exact replacements in the text now; answers what it committed. */
			replace: method(obj({ edits: arr(TextReplacement), mark: Mark, session: ShownSession }), Written),
			/** The server's whole new text (three-way from `base` when given); answers what it committed. */
			setText: method(obj({ text: str(), base: opt(str()), mark: Mark, session: ShownSession }), Written),
		},
	});
}

/** Serves text `owner`'s store and its owner (one per thing) on `host`. */
export function serveThingText(host: FacetHost<PiRoamPrincipal>, owner: ThingTextOwner): void {
	serveTextStore(host, owner.store);
	host.serve(owner.Owner, ({ thing, key }, self) => serveOwner(owner, thing as ThingId, key, self));
}

/** The owner's members for thing `thing` (see the file's head). */
function serveOwner(
	{ name, store, source: sourceOf, maxLength, check }: ThingTextOwner,
	thing: ThingId,
	key: string,
	self: Self<PiRoamPrincipal>,
): Implementation<TextOwnerContract, Ctx<PiRoamPrincipal>> {
	const source = sourceOf({ thing, store: textStoreHandle(self, store, storedAs(thing, key)) });
	const cursors = self.events<TextCursor>();
	// When the ids are due a fold (`text-fold.ts`): checked after each batch, measured every so many mutations.
	const watch = foldWatch();
	// The server's own clients, one per caller's mark (each agent its own: its own colour and caret), each its number,
	// next bunch and batch, joined at the caller's first edit (an agent's replacement, an outside change) since the last
	// fold on this owner: a fold forgets them (they join again), so they never outgrow what one lineage saw.
	const own = new Map<string, Promise<{ readonly client: number; bunches: number; seq: number }>>();
	// The server's own mark: outside changes are its edits.
	const serverMark = markOf(callerKeyOf({ kind: "server" }));
	// A keyed text notes itself among its thing's texts before its first step, once per owner: the thing's retirement
	// then retires it too (`TextStoreOwner`'s `retire`), whatever the kind remembers.
	const kept = self.get(store.Store, {});
	let tracking: Promise<unknown> | undefined;
	const tracked = async (ctx: Ctx<PiRoamPrincipal>) => {
		if (key === "") return;
		tracking ??= kept.track({ thing, key }, ctx).catch((error: unknown) => {
			tracking = undefined;
			throw error;
		});
		await tracking;
	};
	/**
	 * Folds the ids of lineage `lineage` into a new one: a commit of its own, its row telling every client. Two steps
	 * finding a fold due at once fold once: the second finds the lineage left.
	 */
	const fold = async (lineage: string, ctx: Ctx<PiRoamPrincipal>) => {
		const folded = await source.commit(
			(current) =>
				current.lineage === lineage
					? { ...foldStep(current, uuidv7()), result: true }
					: { state: current, row: undefined, result: false },
			ctx,
		);
		if (folded) own.clear();
	};
	/** The server client of the caller marked `mark`, joined at its first edit. */
	const ownClient = (mark: string, ctx: Ctx<PiRoamPrincipal>) => {
		let joining = own.get(mark);
		if (joining === undefined) {
			joining = source
				.commit((current) => {
					// A number only: the server's edits never retry, so no member keeps evidence for them.
					const join = joined(current, "");
					return { state: join.state, row: join.row, result: { client: join.client, bunches: 0, seq: 1 } };
				}, ctx)
				.catch((error: unknown) => {
					// A join that failed is tried again by the next edit.
					own.delete(mark);
					throw error;
				});
			own.set(mark, joining);
		}
		return joining;
	};
	/**
	 * Applies the server edit of the caller marked `mark` (`made` on the state now, in bunches it gets from `bunch`; every
	 * mutation it makes must apply), refused before anything is written when `check` refuses the text it leaves; shows
	 * where it wrote as the cursor of session `session`'s agents (it fades: `AGENT_CURSOR_MS`), unless `null`; answers
	 * what it committed.
	 */
	const serverEdit = async (
		mark: string,
		session: SessionId | null,
		made: (current: OwnerState, bunch: () => string) => Mutation[],
		ctx: Ctx<PiRoamPrincipal>,
	): Promise<TextWritten> => {
		await tracked(ctx);
		const me = await ownClient(mark, ctx);
		const { written, due, lineage, selection } = await source.commit((current) => {
			const bunch = () => `${me.client.toString(36)}.${(me.bunches++).toString(36)}`;
			const mutations = made(current, bunch);
			const seq = me.seq++;
			const { state, row } = applyBatch(current, me.client, seq, mutations);
			checkLength(state, current, maxLength, name);
			const text = state.text.text.toString();
			check?.(text);
			take(state, me.client, seq, state.counter);
			const result = {
				written: { counter: state.counter, text },
				due: foldDue(state, mutations.length, watch),
				lineage: state.lineage,
				selection: lastWritten(mutations),
			};
			return { state, row, result };
		}, ctx);
		if (selection !== undefined && session !== null)
			cursors.emit({ kind: "agent", session, client: me.client, selection, lineage });
		if (due) await fold(lineage, ctx);
		return written;
	};
	const setText = (
		mark: string,
		session: SessionId | null,
		text: string,
		base: string | undefined,
		ctx: Ctx<PiRoamPrincipal>,
	) => serverEdit(mark, session, (current, bunch) => textAsMutations(current, text, base, bunch), ctx);
	const follow = source.follow;
	if (follow !== undefined)
		self.open(
			// Outside changes are the server's own: no cursor shows them.
			async () =>
				follow({
					setText: async (text, ctx, options = {}) =>
						void (await setText(await serverMark, null, text, options.base, ctx)),
				}),
			(stop) => stop(),
		);
	return {
		log: source.log,
		cursors,
		open: async ({ mark, client }, ctx) => {
			await tracked(ctx);
			const opened = await source.commit((current) => {
				// A member reopening (behind the window, after a fold or the owner's restart) keeps its number and learns
				// the last batch of it taken; no row: nothing changed.
				const member = client === undefined ? undefined : current.members.get(client);
				if (client !== undefined && member?.mark === mark)
					return { state: current, row: undefined, result: { state: current, client, taken: member.seq } };
				const join = joined(current, mark);
				return { state: join.state, row: join.row, result: { state: join.state, client: join.client, taken: 0 } };
			}, ctx);
			// Made whole outside the line: O(n), and nothing else waits for it.
			return { snapshot: snapshotOf(opened.state), client: opened.client, taken: opened.taken };
		},
		edit: async ({ mark, lineage, client, seq, mutations }, ctx) => {
			// Wire input: a client makes ids only in its own bunches.
			const prefix = `${client.toString(36)}.`;
			if (!mutations.every((mutation) => ownsIds(mutation, prefix)))
				throw invalid("args", `${name}: a mutation makes ids outside client ${client}'s bunches`);
			const { edited, due } = await source.commit((current): TextStep<{ edited: TextEdited; due: boolean }> => {
				const member = current.members.get(client);
				// Not this caller's client (or one the text forgot), or made on ids the text has left: it reopens first. The
				// answer is the owner's word that nothing of the batch was taken.
				if (member === undefined || member.mark !== mark || lineage !== current.lineage)
					return { state: current, row: undefined, result: { edited: RESYNC, due: false } };
				// Taken already (its answer was lost): its row is in the log or the snapshot; nothing changes twice.
				if (seq <= member.seq) return { state: current, row: undefined, result: { edited: APPLIED, due: false } };
				const { state, row } = applyBatch(current, client, seq, mutations);
				checkLength(state, current, maxLength, name);
				take(state, client, seq, state.counter);
				return { state, row, result: { edited: APPLIED, due: foldDue(state, mutations.length, watch) } };
			}, ctx);
			// The fold after the batch's own commit: its row follows the batch's.
			if (due) await fold(lineage, ctx);
			return edited;
		},
		select: async ({ mark, by, client, selection, lineage }, ctx) => {
			// Checked against the members as committed: a select from a caller that isn't the client's member changes
			// nothing.
			if (selection !== null) {
				// On a lineage the text has left, it names nothing here.
				const shows = await source.read(
					(current) => current.members.get(client)?.mark === mark && current.lineage === lineage,
					ctx,
				);
				if (shows && by !== null) cursors.emit({ ...by, client, selection, lineage });
				return null;
			}
			// It leaves: its membership goes (its session sends this once nothing of it is pending), and its cursor.
			const leaves = await source.commit((current) => {
				if (current.members.get(client)?.mark !== mark) return { state: current, row: undefined, result: false };
				return { ...left(current, client), result: true };
			}, ctx);
			if (leaves && by !== null) cursors.emit({ ...by, client, selection: null, lineage });
			return null;
		},
		read: (ctx) =>
			source.commit(
				(current) => ({
					state: current,
					row: undefined,
					result: { text: current.text.text.toString(), counter: current.counter },
				}),
				ctx,
			),
		start: async ({ text }, ctx) => {
			await tracked(ctx);
			// Wire input: a lone surrogate would leave a text no side can send.
			if (!text.isWellFormed()) throw textRefused("a first text would split a character", "textSplitsCharacter");
			if (maxLength !== undefined && text.length > maxLength) throw tooLong(name, text.length, maxLength);
			check?.(text);
			return source.start(text, ctx);
		},
		quote: ({ anchors }, ctx) =>
			source.commit((current) => ({ state: current, row: undefined, result: quoted(current, anchors, name) }), ctx),
		replace: ({ edits, mark, session }, ctx) =>
			serverEdit(mark, session, (current, bunch) => replacementsAsMutations(current, edits, bunch), ctx),
		setText: ({ text, base, mark, session }, ctx) => setText(mark, session, text, base, ctx),
	};
}

const APPLIED: TextEdited = { kind: "applied" };

const RESYNC: TextEdited = { kind: "resync" };

/**
 * The mark a member's caller is known by on the log every reader follows: a digest of its caller key, so the key itself
 * (a person's id) never goes out with the text. 128 bits of SHA-256, base64url.
 */
async function markOf(key: string): Promise<string> {
	const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key)));
	let bytes = "";
	for (const byte of digest.subarray(0, 16)) bytes += String.fromCharCode(byte);
	return btoa(bytes).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

/** What each of `anchors` names in `state`'s text: refused whole when one is of another lineage. O(anchors · log n). */
function quoted(state: LogState, anchors: readonly TextAnchor[], name: string): TextQuote[] {
	return anchors.map((anchor) => {
		if (anchor.lineage !== state.lineage)
			throw invalid("args", `${name}: an anchor of lineage ${anchor.lineage}, the text's is ${state.lineage}`, {
				message: messages.message("textMoved"),
			});
		const stretch = placeOf(state.text.ids, anchor);
		// Wire input: ids this text never made.
		if (stretch === undefined) throw invalid("args", `${name}: an anchor names ids the text doesn't have`);
		if (stretch === "deleted") return { kind: "deleted" };
		const { from, to } = stretch;
		// A stretch ending inside a character would quote half of it: a text no side can send.
		if (splitsPair(state.text.text, from) || splitsPair(state.text.text, to))
			throw textRefused("an anchor's stretch would split a character", "textSplitsCharacter");
		return { kind: "text", from, to, text: state.text.text.sliceString(from, to) };
	});
}

/**
 * Where `mutations` wrote last, as a selection of ids: the last insert's characters selected, or a caret where the
 * last delete took its stretch; `undefined` when they wrote nothing.
 */
function lastWritten(mutations: readonly Mutation[]): TextSelection | undefined {
	const last = mutations.at(-1);
	if (last === undefined) return undefined;
	switch (last[0]) {
		case 0:
		case 1:
			return [last[1], last[2], last[1], last[2] + last[3].length];
		case 2:
		case 3:
			return [last[1], last[2], last[3], last[4] + last[5].length - 1];
		case 4:
			// The start's id is deleted: a cursor at it stands where its stretch was.
			return [last[1], last[2], last[1], last[2]];
	}
}

/** Kind hook `deleted` (if any), then the retirement of the thing's text of each of `owners`: safe to repeat. */
export function deletedWithTexts(deleted: Deleted | undefined, owners: readonly ThingTextOwner[]): Deleted | undefined {
	if (owners.length === 0) return deleted;
	return async (thing, ctx) => {
		await deleted?.(thing, ctx);
		for (const { store } of owners) await (await ctx.get(store.Store, {})).retire({ thing }, ctx);
	};
}

/** Whether `mutation` makes ids only in bunches starting with `prefix` (a delete makes none). */
function ownsIds(mutation: Mutation, prefix: string): boolean {
	switch (mutation[0]) {
		case 0:
		case 1:
			return mutation[1].startsWith(prefix);
		case 2:
		case 3:
			return mutation[3].startsWith(prefix);
		case 4:
			return true;
	}
}

/** Refuses a step that leaves the text longer than `maxLength` and longer than it was. */
function checkLength(state: LogState, before: LogState, maxLength: number | undefined, name: string): void {
	const length = state.text.text.length;
	if (maxLength === undefined || length <= maxLength || length <= before.text.text.length) return;
	throw tooLong(name, length, maxLength);
}

/** The refusal of a text `length` code units long, past `maxLength`. */
function tooLong(name: string, length: number, maxLength: number) {
	return invalid("args", `${name}: the text would be ${length} code units long; at most ${maxLength}`, {
		message: messages.message("textTooLong"),
	});
}

/**
 * `edits` as the server's mutations on `current`, each `old` exactly once in the text as the edits before left it:
 * a delete of its stretch and an insert after the character before it, in a bunch of its own. Refused before anything
 * is made when one doesn't apply or would split a character.
 */
function replacementsAsMutations(
	current: LogState,
	edits: readonly TextReplacement[],
	bunch: () => string,
): Mutation[] {
	const made: Mutation[] = [];
	let state = current.text;
	for (const edit of edits) {
		const text = state.text.toString();
		const at = text.indexOf(edit.old);
		if (at < 0)
			throw textRefused(`a replacement's old text is not in the text: ${preview(edit.old)}`, "textNotFound");
		if (text.indexOf(edit.old, at + 1) >= 0)
			throw textRefused(
				`a replacement's old text is in the text more than once (give more of it): ${preview(edit.old)}`,
				"textNotUnique",
			);
		// Wire input: a lone surrogate, or a stretch ending inside a character, would leave a text no side can send.
		if (!edit.new.isWellFormed() || splitsPair(state.text, at) || splitsPair(state.text, at + edit.old.length))
			throw textRefused(`a replacement would split a character: ${preview(edit.old)}`, "textSplitsCharacter");
		state = appliedAll(state, stretchAsMutations(state, at, at + edit.old.length, edit.new, bunch), made);
	}
	return made;
}

/**
 * The text `next` as the server's mutations on `current`. Without `base`: the one stretch where they differ. With
 * `base` (the text `next` was made from): the stretch where `base` and `next` differ, mapped over the stretch where
 * `base` and the text now differ (`ChangeSet.map`), so what others wrote since `base` stays; where both changed the same
 * place, both are kept, `next`'s change at the edge of theirs.
 */
function textAsMutations(current: LogState, next: string, base: string | undefined, bunch: () => string): Mutation[] {
	// Wire input: a lone surrogate would leave a text no side can send.
	if (!next.isWellFormed() || (base !== undefined && !base.isWellFormed()))
		throw textRefused("a whole text would split a character", "textSplitsCharacter");
	const text = current.text.text.toString();
	const wanted = changeOf(base ?? text, next);
	const changes = base === undefined ? wanted : wanted.map(changeOf(base, text));
	// Last first: each change's positions are in the text now, which those after it don't move.
	const stretches: { from: number; to: number; insert: string }[] = [];
	changes.iterChanges((from, to, _fromB, _toB, inserted) => {
		stretches.push({ from, to, insert: inserted.toString() });
	});
	const made: Mutation[] = [];
	let state = current.text;
	for (const { from, to, insert } of stretches.reverse())
		state = appliedAll(state, stretchAsMutations(state, from, to, insert, bunch), made);
	return made;
}

/** `mutations` applied to `state` in order, each pushed to `made`: the state after them. Each must apply (made on it). */
function appliedAll(state: TextState, mutations: readonly Mutation[], made: Mutation[]): TextState {
	let after = state;
	for (const mutation of mutations) {
		const applied = applyMutation(after, mutation);
		if (applied.kind === "dropped") throw invalid("args", "text: a server edit's mutation didn't apply");
		after = applied.state;
		made.push(mutation);
	}
	return after;
}

/** Replacing `from` to `to` of `state` with `insert`: a delete and an insert after the character before `from`. */
function stretchAsMutations(
	state: TextState,
	from: number,
	to: number,
	insert: string,
	bunch: () => string,
): Mutation[] {
	const made: Mutation[] = [];
	if (to > from) made.push(deleteOf(state.ids, from, to));
	if (insert !== "") {
		const after = from === 0 ? null : state.ids.at(from - 1);
		made.push([2, after?.bunchId ?? null, after?.counter ?? 0, bunch(), 0, insert]);
	}
	return made;
}

/** The start of `text` for a refusal: enough to find it. */
function preview(text: string): string {
	return JSON.stringify(text.length > 80 ? `${text.slice(0, 80)}…` : text);
}

/** A replacement that doesn't apply (`detail` for agents and logs, `key` the message people read). */
function textRefused(detail: string, key: "textNotFound" | "textNotUnique" | "textSplitsCharacter") {
	return invalid("args", `text: ${detail}`, { message: messages.message(key) });
}
