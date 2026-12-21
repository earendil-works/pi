// A shared text as one editor drives it (target §4, "A text per thing"; its page part for `useCollabText`): opens a
// snapshot, follows the owner's log, sends the editor's edits a batch at a time, resyncs when it fell behind or its
// batch came back `resync`, and shows and sees cursors. The rules of what is sent and shown are `text-client.ts`'s;
// this module only moves things between the editor, the client and the owner, and decides when.
//
// When: the editor's edits are taken at once (they show at once) and sent once per `schedule` tick (an animation frame
// on the page: typing within a frame is one batch), at most one batch out; the next goes when the answer comes (at once
// while a `flush` or a close waits for the edits: a hidden tab gives no frames). A batch whose call failed (the link
// went, the owner restarted) goes again when the next log value arrives, which is when the link is back: no timers.
// Cursors: the own one is sent at most once per tick, when it moved, and at once after a fold (its ids made anew); a
// cursor not heard from for `CURSOR_GONE_MS` is dropped (an agent's after `AGENT_CURSOR_MS`: it shows where an edit
// just wrote), and each client sends its cursor again every `CURSOR_AGAIN_MS` while it is open, so a page closed
// without a word (a crash, a lost link) leaves no cursor behind for long.

import type { ChangeSet } from "@codemirror/state";
import {
	type Context,
	type EventMember,
	invalid,
	isChordError,
	type NativeWatchable,
	type RefState,
	type Watchable,
} from "@earendil-works/pi-roam/v1";
import { messages } from "./messages.ts";
import type { AnchorRange, TextAnchor } from "./text-anchor.ts";
import { TextClient } from "./text-client.ts";
import type { TextLog, TextOpened } from "./text-log.ts";
import type { CursorOwner, TextCursor, TextEditArgs, TextEdited, TextSelection } from "./thing-text.ts";

/** What a session reaches of a text's members, as a holder of the kind's object has them. */
export type TextPort = {
	readonly log: Watchable<TextLog>;
	/** The held reference's state: once live again after a drop, a batch whose call failed goes again. */
	readonly state: NativeWatchable<RefState>;
	readonly cursors: EventMember<TextCursor>;
	open(args: { readonly client?: number }, ctx: Context): Promise<TextOpened>;
	select(
		args: { readonly lineage: string; readonly client: number; readonly selection: TextSelection | null },
		ctx: Context,
	): Promise<null>;
	/** Absent for a reader: their edits are not taken. */
	readonly edit?: (args: TextEditArgs, ctx: Context) => Promise<TextEdited>;
};

/**
 * Someone else's cursor as an editor draws it: whose (a person by name; an agent by its session, which the page names
 * as its reader may see it) and their selection's positions in the text shown.
 */
export type ShownCursor = CursorOwner & { readonly client: number; readonly anchor: number; readonly head: number };

/** The own selection's positions in the text shown. */
type SelectionAt = { readonly anchor: number; readonly head: number };

/** Someone else's cursor as heard: whose, their selection, its lineage, and when it was heard. */
type Other = {
	readonly owner: CursorOwner;
	readonly selection: TextSelection;
	readonly lineage: string;
	readonly heard: number;
};

/** What a session tells its editor. */
export type SessionListener = {
	/** The text shown changed (others' edits, a correction): apply `changes` to the editor's document. */
	changes(changes: ChangeSet): void;
	/** Others' cursors moved, came or went (positions in the text shown now). */
	cursors(): void;
	/** An edit was refused for good (`error`, its words in the caller's language through the page). */
	refused(error: unknown): void;
};

/** Calls `fn` once on the next tick (an animation frame on the page); answers its cancel. */
export type Schedule = (fn: () => void) => () => void;

/**
 * How long an agent's cursor shows after its edit: an agent's edit is a moment, not a presence, so its caret marks where
 * it just wrote and goes, and a finished agent leaves none behind. Long enough to see a run of edits as one presence.
 */
export const AGENT_CURSOR_MS = 4_000;

/** A cursor not heard from this long is dropped: three times `CURSOR_AGAIN_MS`, so one lost refresh drops nothing. */
export const CURSOR_GONE_MS = 60_000;

/** How often an open session sends its cursor again, so others can tell it is still there. */
export const CURSOR_AGAIN_MS = 20_000;

/**
 * How long a closing session waits for its pending edits to go out (an editor unmounted with a frame's typing): long
 * enough for a dropped link to come back; past it the session ends without leaving, so its membership stays.
 */
export const CLOSE_DRAIN_MS = 10_000;

/** A shared text as one editor drives it (see the file's head). */
export class TextSession {
	readonly #port: TextPort;
	readonly #client: TextClient;
	#listener: SessionListener | undefined;
	readonly #schedule: Schedule;
	readonly #context: Context;
	#watch: Awaited<ReturnType<Watchable<TextLog>["watch"]>> | undefined;
	#stopCursors: (() => void) | undefined;
	#stopState: (() => void) | undefined;
	/** Whether a send waits for the next tick. */
	#sendQueued = false;
	#cancelSelect: (() => void) | undefined;
	#again: ReturnType<typeof setInterval> | undefined;
	#resync = false;
	/** The reopen being read, while one is: never two at once. */
	#reopening: Promise<void> | undefined;
	/** Who waits for the pending edits to be taken (`flush`). */
	readonly #flushes: { resolve(): void; reject(error: unknown): void }[] = [];
	#closed = false;
	/** The session closed (its drain done or given up): nothing is sent any more. */
	#ended = false;
	/** Cancels the send queued for the next tick, while one is. */
	#cancelSend: (() => void) | undefined;
	#selection: TextSelection | null = null;
	#sentSelection: TextSelection | null | undefined;
	readonly #others = new Map<number, Other>();
	/** Who follows the text besides the editor (`follow`): told after every change it shows. */
	readonly #followers = new Set<() => void>();
	/** The timer that drops the next cursor to fade (an agent's after its edit, anyone's not heard from), while one shows. */
	#fade: ReturnType<typeof setTimeout> | undefined;

	private constructor(
		port: TextPort,
		opened: TextOpened,
		listener: SessionListener | undefined,
		schedule: Schedule,
		context: Context,
	) {
		this.#port = port;
		this.#client = new TextClient(opened);
		this.#listener = listener;
		this.#schedule = schedule;
		this.#context = context;
	}

	/** Opens a session on `port`: its snapshot read, its log and cursors followed until `close` or `context` ends. */
	static async open(
		port: TextPort,
		listener: SessionListener | undefined,
		schedule: Schedule,
		context: Context,
	): Promise<TextSession> {
		const session = new TextSession(port, await port.open({}, context), listener, schedule, context);
		await session.#start();
		return session;
	}

	/** Tells `listener` from now on (`undefined`: nobody; the editor reads `text` when it comes back). */
	listen(listener: SessionListener | undefined): void {
		this.#listener = listener;
	}

	/**
	 * Calls `onChange` after every change of the text shown (the person's own edits, others' rows, a correction, a
	 * reopen, a fold), and when one of this client's own rows arrives (an acknowledgement: what `committedRangeOf`
	 * answers may change while the text shown doesn't), beside the editor's listener: a view rendering the text, a list
	 * of what is anchored in it. Answers the stop.
	 */
	follow(onChange: () => void): () => void {
		this.#followers.add(onChange);
		return () => void this.#followers.delete(onChange);
	}

	/** The text shown. */
	get text(): TextClient["text"] {
		return this.#client.text;
	}

	/** Whether edits wait to be sent or answered. */
	get pending(): boolean {
		return this.#client.pending;
	}

	/** Others' cursors, where they are in the text shown (those whose ids aren't here yet left out). */
	cursors(): ShownCursor[] {
		const now = Date.now();
		const shown: ShownCursor[] = [];
		for (const [client, other] of this.#others) {
			if (now >= expiryOf(other)) {
				this.#others.delete(client);
				continue;
			}
			// Ids name characters within one lineage: one of another (before or after a fold) waits for its next word.
			if (other.lineage !== this.#client.lineage) continue;
			const anchor = this.#client.positionOf([other.selection[0], other.selection[1]]);
			const head = this.#client.positionOf([other.selection[2], other.selection[3]]);
			if (anchor !== undefined && head !== undefined) shown.push({ ...other.owner, client, anchor, head });
		}
		return shown;
	}

	/**
	 * Takes the editor's `changes` on the text shown (they show at once) and sends them on the next tick. Answers a
	 * correction for the editor when one couldn't be taken as it was.
	 */
	edit(changes: ChangeSet): ChangeSet | undefined {
		const correction = this.#client.edit(changes);
		this.#changed();
		this.#sendSoon();
		return correction;
	}

	/**
	 * The stretch from `from` to `to` (excluded; `to > from`) of the text shown, as an anchor (`text-anchor.ts`): what a
	 * comment holds, so it moves with the edits around it and inside it.
	 */
	anchor(from: number, to: number): TextAnchor {
		return this.#client.anchor(from, to);
	}

	/**
	 * Where `anchor` is in the owner's text as this session last received it, its own pending edits left out
	 * (`TextClient.committedRangeOf`): what a comment sent now may name, and the only word on a deletion that counts.
	 */
	committedRangeOf(anchor: TextAnchor): AnchorRange {
		return this.#client.committedRangeOf(anchor);
	}

	/**
	 * Where `anchor` is in the text shown now: its range (with the anchor as the text names it now, to keep instead),
	 * `deleted` once every character of it was, or `lost` (made before an older fold than the last this session saw).
	 */
	rangeOf(anchor: TextAnchor): AnchorRange {
		return this.#client.rangeOf(anchor);
	}

	/** The editor's selection moved: shown to the others on the next tick. */
	select(anchor: number, head: number): void {
		const a = this.#client.cursorAt(anchor);
		const h = this.#client.cursorAt(head);
		this.#selection = [a[0], a[1], h[0], h[1]];
		this.#cancelSelect ??= this.#schedule(() => {
			this.#cancelSelect = undefined;
			void this.#sendSelection();
		});
	}

	/**
	 * Resolves once every edit taken so far is the owner's (sent now, not on the next tick; across split batches,
	 * resyncs and a dropped link); rejects with the refusal when one is refused for good or given up, and once the
	 * session ended with edits not sent. What a Done waits for.
	 */
	flush(): Promise<void> {
		if (!this.#client.pending) return Promise.resolve();
		if (this.#ended) return Promise.reject(notSent());
		const { promise, resolve, reject } = Promise.withResolvers<void>();
		this.#flushes.push({ resolve, reject });
		void this.#send();
		return promise;
	}

	/**
	 * Ends the session: its pending edits go out first (for at most `CLOSE_DRAIN_MS`, the reference and context kept for
	 * that), then its follows stop and it leaves the text (its cursor goes from the others' editors, its membership with
	 * it). One whose edits could not go out doesn't leave: the owner keeps its membership for a reopen.
	 */
	async close(): Promise<void> {
		if (this.#closed) return;
		this.#closed = true;
		this.#cancelSelect?.();
		clearInterval(this.#again);
		// No cursor matters any more: none is heard, and no fade is pending.
		this.#stopCursors?.();
		clearTimeout(this.#fade);
		const drained = await within(this.#drained(), CLOSE_DRAIN_MS);
		this.#stopState?.();
		await this.#watch?.stop();
		this.#followers.clear();
		// Ended either way: no queued send runs any more.
		this.#ended = true;
		this.#cancelSend?.();
		if (!drained) {
			// Whoever still waits for the edits hears they were not sent.
			for (const flush of this.#flushes.splice(0)) flush.reject(notSent());
			return;
		}
		// Its last word, best effort and bounded too: an owner out of reach keeps the membership, which a reopen confirms.
		await within(
			this.#port
				.select({ lineage: this.#client.lineage, client: this.#client.client, selection: null }, this.#context)
				.catch(() => null),
			CLOSE_DRAIN_MS,
		);
	}

	async #start(): Promise<void> {
		const watch = await this.#port.log.watch(this.#context);
		this.#watch = watch;
		this.#receive(watch.value);
		watch.start(async (call) => {
			if (call.kind === "value") this.#receive(call.value);
		});
		const state = await this.#port.state.watch(this.#context);
		this.#stopState = () => void state.stop();
		state.start(async (call) => {
			if (call.kind !== "value" || call.value.kind !== "live") return;
			// Back after a drop: what failed meanwhile goes again.
			if (this.#resync) await this.#resyncNow();
			else this.#sendNext();
		});
		const subscription = await this.#port.cursors.on(({ value }) => this.#heard(value), this.#context);
		this.#stopCursors = () => subscription.stop();
		this.#again = setInterval(() => {
			this.#sentSelection = undefined;
			void this.#sendSelection();
		}, CURSOR_AGAIN_MS);
	}

	#receive(log: TextLog): void {
		this.#take(log);
		// The link is back, or the owner moved on: a batch whose call failed goes again.
		this.#sendNext();
	}

	/** Takes log value `log`: the editor and followers told, a reopen started when it needs one; nothing is sent. */
	#take(log: TextLog): void {
		if (this.#closed && this.#flushes.length === 0) return;
		const lineage = this.#client.lineage;
		// A fold among the rows: the own selection's ids are the old lineage's, so it is taken by position first.
		const at = log.lineage === lineage ? undefined : this.#selectionAt();
		const received = this.#client.receive(log);
		if (received.kind === "resync") {
			this.#resync = true;
			void this.#resyncNow();
			return;
		}
		if (received.changes !== undefined) this.#listener?.changes(received.changes);
		if (this.#client.lineage !== lineage) this.#refolded(at, received.changes);
		if (received.changes !== undefined || received.own || this.#client.lineage !== lineage) this.#changed();
		this.#settled();
	}

	/**
	 * The text is on another lineage now (`changes` took the editor there): the own selection, at `at` before them, is
	 * taken again as the new ids and sent anew (ids of two lineages may spell the same and mean other characters), and
	 * the editor places the others' cursors again (those of the old lineage hide until they are sent anew).
	 */
	#refolded(at: SelectionAt | undefined, changes: ChangeSet | undefined): void {
		this.#sentSelection = undefined;
		if (at !== undefined) this.#reselect(at, changes);
		this.#listener?.cursors();
	}

	/** Tells the followers something they follow changed (see `follow`). */
	#changed(): void {
		for (const onChange of this.#followers) onChange();
	}

	/** Tells whoever waits in `flush` once nothing is pending. */
	#settled(): void {
		if (this.#client.pending) return;
		for (const flush of this.#flushes.splice(0)) flush.resolve();
	}

	/** Where the own selection is in the text shown, unless there is none. */
	#selectionAt(): SelectionAt | undefined {
		const selection = this.#selection;
		if (selection === null) return undefined;
		const anchor = this.#client.positionOf([selection[0], selection[1]]);
		const head = this.#client.positionOf([selection[2], selection[3]]);
		// Unknown only when the batch that made its ids was refused.
		return anchor === undefined || head === undefined ? undefined : { anchor, head };
	}

	/**
	 * The ids were made anew (a fold): the own selection, at `at` before `changes` (the editor's, from the text shown
	 * then), taken as the new lineage's ids and shown to the others again at once, so it stays where it was on every page.
	 */
	#reselect(at: SelectionAt, changes: ChangeSet | undefined): void {
		this.select(changes?.mapPos(at.anchor) ?? at.anchor, changes?.mapPos(at.head) ?? at.head);
	}

	#heard(cursor: TextCursor): void {
		if (this.#closed) return;
		if (cursor.client === this.#client.client) return;
		const { client, selection, lineage } = cursor;
		if (selection === null) this.#others.delete(client);
		else this.#others.set(client, { owner: ownerOf(cursor), selection, lineage, heard: Date.now() });
		this.#listener?.cursors();
		this.#fadeNext();
	}

	/**
	 * Tells the editor again when the next cursor fades (an agent's `AGENT_CURSOR_MS` after its edit, anyone's
	 * `CURSOR_GONE_MS` after they were last heard), and so on until none is left: one timer, however many cursors, so a
	 * vanished person's caret goes on an idle text too. Cost: one walk of the others' cursors per cursor heard.
	 */
	#fadeNext(): void {
		clearTimeout(this.#fade);
		this.#fade = undefined;
		let next: number | undefined;
		for (const other of this.#others.values()) {
			const expiry = expiryOf(other);
			if (next === undefined || expiry < next) next = expiry;
		}
		if (next === undefined) return;
		// One already due (the page stalled past it before a cursor was heard) fades at once: never a negative delay.
		this.#fade = setTimeout(
			() => {
				const now = Date.now();
				for (const [client, other] of this.#others) if (now >= expiryOf(other)) this.#others.delete(client);
				this.#listener?.cursors();
				this.#fadeNext();
			},
			Math.max(0, next - Date.now()),
		);
	}

	/**
	 * Resolves once every edit went out (flushed again after a refusal: a refusal settles one batch, not those after it);
	 * `close` bounds it.
	 */
	async #drained(): Promise<void> {
		while (this.#client.pending && !this.#ended) await this.flush().catch(() => undefined);
	}

	/**
	 * Sends the next batch: at once while someone waits for the edits (`flush`, a close's drain: one batch after the
	 * other, never waiting on an animation frame a hidden tab doesn't give), else on the next tick (typing coalesced).
	 */
	#sendNext(): void {
		if (this.#flushes.length > 0) void this.#send();
		else this.#sendSoon();
	}

	#sendSoon(): void {
		if (!this.#client.pending || this.#ended) return;
		if (this.#sendQueued) return;
		this.#sendQueued = true;
		this.#cancelSend = this.#schedule(() => {
			this.#sendQueued = false;
			this.#cancelSend = undefined;
			void this.#send();
		});
	}

	async #send(): Promise<void> {
		const edit = this.#port.edit;
		if (edit === undefined || this.#resync || this.#ended) return;
		const batch = this.#client.send();
		if (batch === undefined) return;
		try {
			const answer = await edit(batch, this.#context);
			// Ended meanwhile (its drain gave up): a late answer changes nothing any more.
			if (this.#ended) return;
			if (answer.kind === "applied") this.#client.answered(batch.seq);
			// Refused on a lineage the client has left: the fold's row remapped the batch already. Refused on the one it
			// is on: either the owner folded, and the fold's row came before this answer (the commit was published first),
			// so the log the reference holds now brings it; or a reopen is needed.
			else if (batch.lineage === this.#client.lineage) {
				// The log the reference holds first, the batch still out: nothing is sent before the reopen is decided (the
				// batch again under a number the owner no longer knows would be an attempt whose answer may be lost).
				this.#take(this.#port.log.value);
				// The owner's word that it took nothing of this attempt: it goes again, unless an earlier attempt's answer
				// was lost and the owner forgot this client (then it is given up: `TextClient.resync`).
				this.#client.declined(batch.seq);
				// Still on that lineage: the owner doesn't know this client's number (it restarted), which a reopen confirms.
				if (this.#client.lineage === batch.lineage) this.#resync = true;
			}
		} catch (error) {
			if (this.#ended) return;
			// Refused for good: an edit the owner won't take (past the text's bound), or Write withdrawn meanwhile.
			if (isChordError(error) && (error.code === "invalid" || error.code === "forbidden")) {
				const changes = this.#client.refused(batch.seq);
				if (changes !== undefined) {
					this.#listener?.changes(changes);
					this.#changed();
				}
				this.#listener?.refused(error);
				for (const flush of this.#flushes.splice(0)) flush.reject(error);
			} else {
				// Sent again with the next log value, once the link is back. A reopen asked for while it was out goes now; a
				// read that fails waits for the next event too.
				this.#client.failed(batch.seq);
				if (this.#resync) await this.#resyncNow();
				return;
			}
		}
		// A resync asked for while the batch was out waited for its answer.
		if (this.#resync) await this.#resyncNow();
		else this.#sendNext();
	}

	/**
	 * Reads a snapshot and takes it, once no batch is out (its answer decides what the snapshot holds of it): one read at
	 * a time however many log values ask for it, the log the reference holds then taken once after it. A read that
	 * fails is tried again with the next log value or when the link is back.
	 */
	#resyncNow(): Promise<void> {
		// A batch out decides first; an ended session reads nothing any more.
		if (this.#client.sending || this.#ended) return Promise.resolve();
		this.#reopening ??= this.#reopen().then((read) => {
			this.#reopening = undefined;
			// The log taken after the snapshot asked for another (the window moved past it meanwhile): read again, now
			// that the guard is down. A read that failed waits for the next log value or the link.
			if (read && this.#resync && !this.#ended) return this.#resyncNow();
		});
		return this.#reopening;
	}

	/** Reads a snapshot and takes it; answers whether it read one. */
	async #reopen(): Promise<boolean> {
		let opened: TextOpened;
		try {
			opened = await this.#port.open({ client: this.#client.client }, this.#context);
		} catch {
			return false;
		}
		// Ended while it was read: nothing is taken any more.
		if (this.#ended) return false;
		this.#resync = false;
		const lineage = this.#client.lineage;
		const counter = this.#client.counter;
		const at = opened.snapshot.lineage === lineage ? undefined : this.#selectionAt();
		const { changes, unconfirmed } = this.#client.resync(opened);
		if (changes !== undefined) this.#listener?.changes(changes);
		this.#sentSelection = undefined;
		if (this.#client.lineage !== lineage) this.#refolded(at, changes);
		// The owner's text as received moved (others' rows, own batches the snapshot acknowledges): what
		// `committedRangeOf` answers may change while the text shown doesn't.
		if (changes !== undefined || this.#client.lineage !== lineage || this.#client.counter !== counter)
			this.#changed();
		if (unconfirmed > 0) {
			// Work was given up: whoever waits for the edits to be the owner's hears so.
			this.#listener?.refused(unconfirmedEdits());
			for (const flush of this.#flushes.splice(0)) flush.reject(unconfirmedEdits());
		}
		if (this.#watch !== undefined) this.#receive(this.#watch.value);
		this.#settled();
		this.#sendNext();
		return true;
	}

	async #sendSelection(): Promise<void> {
		const selection = this.#selection;
		if (this.#closed || selection === null || sameSelection(selection, this.#sentSelection)) return;
		this.#sentSelection = selection;
		await this.#port
			.select({ lineage: this.#client.lineage, client: this.#client.client, selection }, this.#context)
			.catch(() => {
				// Sent again at the next move or refresh.
				this.#sentSelection = undefined;
			});
	}
}

/** When `other`'s cursor fades: an agent's a moment after its edit, anyone's once not heard from for long. */
function expiryOf(other: Other): number {
	return other.heard + (other.owner.kind === "agent" ? AGENT_CURSOR_MS : CURSOR_GONE_MS);
}

/** Whose `cursor` is. */
function ownerOf(cursor: TextCursor): CursorOwner {
	return cursor.kind === "person" ? { kind: "person", name: cursor.name } : { kind: "agent", session: cursor.session };
}

/** Whether `work` settled within `ms` (it goes on, unawaited, past that). */
async function within(work: Promise<unknown>, ms: number): Promise<boolean> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const late = new Promise<false>((resolve) => {
		timer = setTimeout(() => resolve(false), ms);
	});
	try {
		return await Promise.race([work.then(() => true), late]);
	} finally {
		clearTimeout(timer);
	}
}

/** What a flush of an ended session hears: its edits were not sent. */
function notSent() {
	return new Error("pi-roam: the shared text's session ended with edits not sent");
}

/** The refusal a reopen reports when it gave up batches nobody could say were taken. */
function unconfirmedEdits() {
	return invalid(
		"args",
		"text: edits made before the owner forgot this client could not be confirmed, and were not kept",
		{
			message: messages.message("textUnconfirmed"),
		},
	);
}

/** Whether `a` and `b` name the same cursors. */
function sameSelection(a: TextSelection, b: TextSelection | null | undefined): boolean {
	return b !== null && b !== undefined && a[0] === b[0] && a[1] === b[1] && a[2] === b[2] && a[3] === b[3];
}
