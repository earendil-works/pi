// A draft's files from this browser (Max's Composer spec, "Files"): upload chips that become their files' mentions.
// A send while files upload leaves the field at once and goes once they landed: until then it lives only in the page,
// as any send not yet answered; a failure puts it back. A send holding a failed upload sends nothing.
//
// How each upload goes is data in a page slot per person and draft (`Uploads`), so an upload goes on while its
// composer is away and lands into the draft; the file, its abort and the send waiting on it are the running code's
// own. After a reload of the plugin an upload under way still lands, but the new code can't cancel or retry it: it
// never had its file (accepted: a reload is a developer's act). A send holding such a chip sends nothing (never its
// name sent as the file). A page load ends every upload.
//
// Held files (a composer outside a session: `hold`) are pending chips that upload only at a send, into the session it
// makes: the send hands them over to that session's conversation's draft (`Deferred.handOver`, `adopt`), where they
// upload as a send waiting on them, its failures that draft's own (Retry there). A send that fails before it was handed
// over puts them back held. A send waiting on its files says so (`waiting`).
// What the notices and the waiting line say is read from the data by the running code, against its own jobs: after a
// reload of the plugin the new code says what it can do (a failure it can't retry is a file to attach again), and an
// upload the code before still runs keeps its progress shown. Each file's name is in its state, so code that never had
// the file names it without reading the draft.

import type { Host, PersonId } from "@earendil-works/pi-roam/v1";
import { type SlotHandle, slotOf, useHost } from "@earendil-works/pi-roam/v1/web";
import type { MentionChip } from "@earendil-works/pi-roam/v1/web/mentions";
import { isUpload, type Message, type MessageChip, type UploadChip } from "./chips.tsx";
import type { Attach, AttachReport, UploadFailure } from "./contract.web.ts";
import type { DraftStore } from "./draft.ts";
import { messages } from "./messages.ts";
import { transcriptPlugin } from "./plugin.ts";
import { transcriptWeb } from "./web-plugin.ts";

/**
 * How an upload chip's file goes; `name` is the file's, as its chip shows it (the notices of code that never had the
 * file name it by this).
 */
export type UploadState =
	/** Held until a send uploads it (`hold`). */
	| { readonly kind: "pending"; readonly name: string; readonly size: number }
	| { readonly kind: "uploading"; readonly name: string; readonly sent: number; readonly size: number }
	| { readonly kind: "failed"; readonly name: string; readonly why: UploadFailure }
	| { readonly kind: "landed"; readonly mention: MentionChip };

/**
 * What the composer says above the field about the draft's uploads: those failed, the files left out (by name), and
 * after a send that couldn't go, the uploads the code before a reload started, still under way (by name).
 */
export type UploadNotices = {
	readonly failed: readonly { readonly name: string; readonly why: UploadFailure }[];
	readonly leftOut: readonly string[];
	/** Optional: the notices the code before a reload of the plugin wrote have none. */
	readonly stranded?: readonly string[];
	/**
	 * Files whose `File` this code never had (by name): held files the code before a reload of the plugin held and
	 * failed uploads it started (no Retry can reach them), but those a closed notice named. Optional, as `stranded`.
	 */
	readonly unheld?: readonly string[];
};

/** The files the sends waiting on their uploads hold, and how far they went together (bytes). */
export type Waiting = { readonly files: number; readonly sent: number; readonly size: number };

/**
 * How a send's uploads stand: none under way (`ready`), one failed or one this code doesn't run (the code before a
 * reload of the plugin started it: `stranded`; nothing is sent either way), or the send waits for them.
 */
export type Sending =
	| { readonly kind: "ready" }
	| { readonly kind: "failed" }
	| { readonly kind: "stranded" }
	/**
	 * `landed`: the message with its uploads as their mentions, or `undefined` once one failed (the send puts it back).
	 */
	| { readonly kind: "waiting"; readonly landed: Promise<Message | undefined> }
	/** The message holds files (`hold`) that upload once the send knows where (`Deferred`). */
	| { readonly kind: "deferred"; readonly files: Deferred };

/**
 * A send's held files, taken out of the draft (their chips shown on their way meanwhile): `handOver` takes them out of
 * this draft for good, for the draft of the session the send made (`DraftUploads.adopt`); `back` holds them here again,
 * a failed one failed (the send didn't go). Only the first call counts.
 */
export type Deferred = {
	readonly handOver: () => readonly HeldFile[];
	readonly back: () => void;
};

/** A held file on its way into another draft: its chip, as the message holds it, and its file. */
export type HeldFile = { readonly chip: UploadChip; readonly file: File };

/** One draft's uploads (see the file's head), for `useSyncExternalStore`. */
export type DraftUploads = {
	readonly subscribe: (changed: () => void) => () => void;
	/** How chip `id`'s upload goes; `undefined` for one this page doesn't have. */
	readonly state: (id: string) => UploadState | undefined;
	readonly notices: () => UploadNotices;
	/** The files the sends waiting on their uploads hold (`undefined`: none waits). */
	readonly waiting: () => Waiting | undefined;
	/**
	 * Follows the draft's changes until the returned call (its composer's life): an upload whose chip left it is
	 * cancelled, a landed one's chip becomes its mention, a chip with no upload goes.
	 */
	readonly follow: () => () => void;
	/**
	 * Starts the uploads of `files` through an `attach` part's `Attach`: the chips to insert, in order (those over
	 * `ATTACH_MAX` left out).
	 */
	readonly attach: (files: readonly File[], through: AttachThrough) => readonly UploadChip[];
	/** Holds `files` until a send uploads them: the chips to insert, in order (those over `ATTACH_MAX` left out). */
	readonly hold: (files: readonly File[]) => readonly UploadChip[];
	/**
	 * Tries every failed upload in the draft again through the part it went through, as `now` says it attaches (its
	 * current code); one whose part loads stays failed as it was; one whose part attaches no more (gone, the name another
	 * plugin's, reporting `none`) stays failed, saying so (`uploadGone`).
	 */
	readonly retry: (now: AttachPartNow) => void;
	/** Closes the failures' notice (their chips stay negative). */
	readonly dismissFailed: () => void;
	/** Closes the left-out files' notice. */
	readonly dismissLeftOut: () => void;
	/** Closes the notice of the uploads this code doesn't run. */
	readonly dismissStranded: () => void;
	/** Closes the notice of the files this code never had. */
	readonly dismissUnheld: () => void;
	/** At a send of `message`: how its uploads stand (see `Sending`). */
	readonly sending: (message: Message) => Sending;
	/**
	 * A send of another draft's held `files` handed into this one (a new-session screen's first message): uploads them
	 * through `through` as a send of `message` waiting on them, its progress this draft's (`waiting`); answers `message`
	 * with their mentions once all landed, or `undefined` once one failed (failed here, retried as this draft's own).
	 */
	readonly adopt: (
		message: Message,
		files: readonly HeldFile[],
		through: AttachThrough,
	) => Promise<Message | undefined>;
};

/** The largest file attached from this browser (Max's spec): 25 MB. */
export const ATTACH_MAX = 25 * 1024 * 1024;

/** The uploads of `person`'s draft `draft`, over its store `store`: one per draft and running code. */
export function useDraftUploads(person: PersonId, draft: string, store: DraftStore): DraftUploads {
	return draftUploadsOf(useHost(), person, draft, store);
}

/** The uploads of `person`'s draft `draft` on `host`, over its store `store` (see `useDraftUploads`). */
export function draftUploadsOf(host: Host, person: PersonId, draft: string, store: DraftStore): DraftUploads {
	const handle = slotOf(host, Uploads, `${UPLOADS}:${person}:${draft}`);
	let uploads = made.get(handle);
	if (uploads === undefined) {
		uploads = draftUploads(handle, store);
		made.set(handle, uploads);
	}
	return uploads;
}

const UPLOADS = transcriptPlugin.id("uploads");

/** How every draft's uploads go, by person and draft key. */
const Uploads = transcriptWeb.pageSlot<UploadsData | undefined>("uploads", { initial: undefined });

/**
 * One draft's uploads as data: how each chip's upload goes, the files left out, the sends waiting, and which notices
 * were closed. The fields after `failedDismissed` are optional: the data the code before a reload wrote may have none.
 */
type UploadsData = {
	/** By chip id: the uploads this page has (under way, failed, or landed while a send waits on them). */
	readonly states: { readonly [chip: string]: UploadState };
	readonly leftOut: readonly string[];
	/** Whether the failures' notice was closed (until the next failure, or a send it stopped). */
	readonly failedDismissed: boolean;
	/** Whether a send stopped at an upload under way this code doesn't run (until closed or a send goes). */
	readonly strandedSend?: boolean;
	/**
	 * The chips the closed notice of the files this code never had named: a file it didn't name is said (until a send
	 * stops at one again, which says them all).
	 */
	readonly unheldClosed?: readonly string[];
	/** By chip id: the size of each file a send waits on (out of the draft). */
	readonly sending?: { readonly [chip: string]: number };
};

const NO_STATES: UploadsData["states"] = {};

const NO_NOTICES: UploadNotices = { failed: [], leftOut: [], stranded: [], unheld: [] };

const NO_SENDING: NonNullable<UploadsData["sending"]> = {};

const NO_IDS: readonly string[] = [];

const NO_UPLOADS: UploadsData = { states: NO_STATES, leftOut: [], failedDismissed: false };

/** The uploads of the running code, by slot part: made again by new code after a reload of the plugin. */
const made = new WeakMap<SlotHandle<UploadsData | undefined>, DraftUploads>();

/** An `attach` part: its name, and the plugin that gives it (another plugin may give a part of that name). */
export type AttachPartName = { readonly part: string; readonly plugin: string };

/** Where files upload: an `attach` part and its `Attach`, as its current component reports it. */
export type AttachThrough = AttachPartName & { readonly attach: Attach };

/**
 * How an `attach` part attaches now, as its current component reports it (`loading` until it did); `undefined` where
 * the composer has no such part (gone, or the name another plugin's).
 */
export type AttachPartNow = (part: AttachPartName) => AttachReport | undefined;

/**
 * One upload: its chip, its file and the `attach` part it goes through (`undefined`: held until a send gives it; never
 * the part's `Attach`, another plugin's code a failure would keep: a retry asks for the current one), and its try's
 * abort while one runs (`undefined` once it ended: what the `Attach` hung on its signal goes with it). Whether a send
 * waits on it (out of the draft) is the data's (`UploadsData.sending`).
 */
type Job = {
	readonly chip: UploadChip;
	readonly file: File;
	readonly part: AttachPartName | undefined;
	abort: AbortController | undefined;
	/** Resolves once the current try landed, failed or was aborted. */
	settled: Promise<void>;
};

/** The uploads of the draft in `store`, their data in slot part `handle` (see the file's head). */
function draftUploads(handle: SlotHandle<UploadsData | undefined>, store: DraftStore): DraftUploads {
	const jobs = new Map<string, Job>();
	let followers = 0;
	let stopFollowing: (() => void) | undefined;
	const data = (): UploadsData => handle.read() ?? NO_UPLOADS;
	/** Whether a send waits on chip `id`'s file (out of the draft). */
	const waitedOn = (id: string): boolean => data().sending?.[id] !== undefined;
	/** Whether chip `id`'s file is one this code never had, held or failed: it can never go (a reload of the plugin). */
	const neverHad = (id: string, state: UploadState): state is Extract<UploadState, { kind: "pending" | "failed" }> =>
		(state.kind === "pending" || state.kind === "failed") && !jobs.has(id);
	/**
	 * The notices `next` makes for this code: the failures of its jobs that no send waits on, which it can retry (unless
	 * closed), the files left out, the uploads under way it doesn't run after a send stopped at them, and the files it
	 * never had, held or failed, which can never go (but those a closed notice named).
	 */
	const noticesOf = (next: UploadsData): UploadNotices => {
		const sending = next.sending ?? NO_SENDING;
		const failed: { readonly name: string; readonly why: UploadFailure }[] = [];
		if (!next.failedDismissed)
			for (const id of jobs.keys()) {
				const state = next.states[id];
				if (state?.kind === "failed" && sending[id] === undefined)
					failed.push({ name: state.name, why: state.why });
			}
		const stranded: string[] = [];
		const unheld: string[] = [];
		const closed = new Set(next.unheldClosed);
		for (const [id, state] of Object.entries(next.states)) {
			if (neverHad(id, state)) {
				if (!closed.has(id)) unheld.push(state.name);
			} else if (state.kind === "uploading" && !jobs.has(id) && next.strandedSend === true)
				stranded.push(state.name);
		}
		return failed.length === 0 && next.leftOut.length === 0 && stranded.length === 0 && unheld.length === 0
			? NO_NOTICES
			: { failed, leftOut: next.leftOut, stranded, unheld };
	};
	/**
	 * What the sends waiting on their files hold in `next` (see `Waiting`), whichever code runs them; `undefined` while
	 * none waits.
	 */
	const waitingOf = (next: UploadsData): Waiting | undefined => {
		let files = 0;
		let sent = 0;
		let size = 0;
		for (const [id, bytes] of Object.entries(next.sending ?? NO_SENDING)) {
			const state = next.states[id];
			files += 1;
			size += bytes;
			if (state?.kind === "uploading") sent += state.sent;
			else if (state?.kind === "landed") sent += bytes;
		}
		return files === 0 ? undefined : { files, sent, size };
	};
	// What the data last read says, made once per data object (the readers' snapshots keep their identity).
	let read: { readonly of: UploadsData; readonly notices: UploadNotices; readonly waiting: Waiting | undefined } = {
		of: NO_UPLOADS,
		notices: NO_NOTICES,
		waiting: undefined,
	};
	const said = () => {
		const now = data();
		if (read.of !== now) read = { of: now, notices: noticesOf(now), waiting: waitingOf(now) };
		return read;
	};
	/** Writes `next` over the data. */
	const write = (next: Partial<UploadsData>) => {
		handle.set({ ...data(), ...next });
	};
	/** The sends' files with `changed`'s waiting (`true`) or not (`false`). */
	const sendingWith = (changed: readonly Job[], waits: boolean): UploadsData["sending"] => {
		let sending = data().sending ?? NO_SENDING;
		for (const job of changed) {
			const { [job.chip.id]: _gone, ...others } = sending;
			sending = waits ? { ...others, [job.chip.id]: job.file.size } : others;
		}
		return Object.keys(sending).length === 0 ? NO_SENDING : sending;
	};
	/** `states` with `id` set to `state` (`undefined`: removed). */
	const withState = (id: string, state: UploadState | undefined): UploadsData["states"] => {
		const { [id]: _gone, ...others } = data().states;
		if (state !== undefined) return { ...others, [id]: state };
		return Object.keys(others).length === 0 ? NO_STATES : others;
	};
	/** The draft's value with each upload chip `replace` answers for replaced (`undefined`: left out). */
	const replaced = (replace: (chip: UploadChip) => MessageChip | undefined) => {
		const value = store.read().value;
		let changes = false;
		const next = value.flatMap((segment): Message => {
			if (typeof segment === "string" || segment.kind !== "upload") return [segment];
			const by = replace(segment);
			if (by === segment) return [segment];
			changes = true;
			return by === undefined ? [] : [by];
		});
		if (changes) store.edit(next);
	};
	/**
	 * After a change of the draft: an upload whose chip left it (and no send waits on) is cancelled; a landed one's chip
	 * becomes its mention; a chip with no upload (an undo bringing back a cancelled one) goes. Its edits wait for the
	 * change's own notification to end.
	 */
	const follow = () => {
		const { value } = store.read();
		const { states } = data();
		// Typing with no upload anywhere: nothing to look at.
		if (states === NO_STATES && !value.some(isUpload)) return;
		const shown = new Set<string>();
		let stale = false;
		for (const segment of value) {
			if (typeof segment === "string" || segment.kind !== "upload") continue;
			shown.add(segment.id);
			const state = states[segment.id];
			if (state === undefined || state.kind === "landed") stale = true;
		}
		let left = states;
		for (const id of Object.keys(states)) {
			const job = jobs.get(id);
			if (waitedOn(id) || shown.has(id)) continue;
			job?.abort?.abort();
			jobs.delete(id);
			const { [id]: _gone, ...others } = left;
			left = others;
		}
		if (stale)
			queueMicrotask(() => {
				let now = data().states;
				replaced((chip) => {
					const state = now[chip.id];
					if (state === undefined) return undefined;
					if (state.kind !== "landed") return chip;
					jobs.delete(chip.id);
					const { [chip.id]: _gone, ...others } = now;
					now = others;
					return state.mention;
				});
				if (now !== data().states) write({ states: Object.keys(now).length === 0 ? NO_STATES : now });
			});
		if (left !== states) write({ states: Object.keys(left).length === 0 ? NO_STATES : left });
	};
	/** Starts a try of `job` with `attach`; answers its abort. */
	const start = (job: Job, attach: Attach): AbortController => {
		const abort = new AbortController();
		job.abort = abort;
		// The try over, its job keeps no abort: what the `Attach` hung on its signal (another plugin's code) goes with it.
		// A later try's is its own.
		const over = () => {
			if (job.abort === abort) job.abort = undefined;
		};
		const id = job.chip.id;
		const name = job.chip.label;
		write({ states: withState(id, { kind: "uploading", name, sent: 0, size: job.file.size }) });
		let settled: () => void = () => {};
		job.settled = new Promise((resolve) => {
			settled = resolve;
		});
		// A try aborted (its chip gone, a send's attempt ended) settles too: no wait watches it forever.
		abort.signal.addEventListener("abort", () => settled(), { once: true });
		// Its state gone from the data: the code after a reload of the plugin dropped it (its chip left the draft), which
		// can't abort this code's try. A late answer writes nothing, never bringing the upload back; the try still ends,
		// and its job (its `File`) is let go.
		const gone = () => data().states[id] === undefined;
		const progress = (sent: number) => {
			if (abort.signal.aborted || gone()) return;
			write({ states: withState(id, { kind: "uploading", name, sent, size: job.file.size }) });
		};
		attach.upload(job.file, progress, abort.signal).then(
			(result) => {
				over();
				if (abort.signal.aborted) return;
				if (gone()) {
					jobs.delete(id);
					return settled();
				}
				if (result.kind === "failed") {
					write({ states: withState(id, { kind: "failed", name, why: result.why }), failedDismissed: false });
				} else {
					// The editor's id of the new chip: no stored id, a key within the draft.
					const mention: MentionChip = { ...result.mention, id: crypto.randomUUID() };
					if (waitedOn(id)) write({ states: withState(id, { kind: "landed", mention }) });
					else {
						jobs.delete(id);
						write({ states: withState(id, undefined) });
						replaced((chip) => (chip.id === id ? mention : chip));
					}
				}
				settled();
			},
			// Rejected only once aborted: the chip is gone, and nothing waits on it.
			over,
		);
		return abort;
	};
	/**
	 * `message` with `sent`'s chips as their mentions once all landed, else `undefined` (their uploads back in the
	 * draft).
	 */
	const landedOf = async (message: Message, sent: readonly Job[]): Promise<Message | undefined> => {
		const mentions = await mentionsOf(sent);
		if (mentions === undefined) {
			// Back to the draft's: the caller puts the message back before any change of the draft can follow.
			write({ sending: sendingWith(sent, false) });
			return undefined;
		}
		let states = data().states;
		for (const job of sent) {
			jobs.delete(job.chip.id);
			const { [job.chip.id]: _gone, ...others } = states;
			states = others;
		}
		write({ states: Object.keys(states).length === 0 ? NO_STATES : states, sending: sendingWith(sent, false) });
		return withMentions(message, mentions);
	};
	/** Once every job of `sent` settled its current try: their mentions by chip id, or `undefined` if one failed. */
	const mentionsOf = async (sent: readonly Job[]): Promise<ReadonlyMap<string, MentionChip> | undefined> => {
		// A retry while waiting makes a new `settled`: wait until every job's current try settled.
		for (;;) {
			const tries = sent.map((job) => job.settled);
			await Promise.all(tries);
			if (sent.every((job, at) => job.settled === tries[at])) break;
		}
		const mentions = new Map<string, MentionChip>();
		for (const job of sent) {
			const state = data().states[job.chip.id];
			if (state?.kind === "landed") mentions.set(job.chip.id, state.mention);
		}
		return mentions.size < sent.length ? undefined : mentions;
	};
	/** A send's held files `sent`, taken out of the draft (see `Deferred`). */
	const deferred = (sent: readonly Job[]): Deferred => {
		let done = false;
		/** Ends the send's hold on `sent`: each chip's state as `next` answers for it (`undefined`: gone from here). */
		const end = (next: (job: Job, state: UploadState | undefined) => UploadState | undefined) => {
			let states = data().states;
			for (const job of sent) {
				const { [job.chip.id]: state, ...others } = states;
				const after = next(job, state);
				states = after === undefined ? others : { ...others, [job.chip.id]: after };
			}
			return { states: Object.keys(states).length === 0 ? NO_STATES : states, sending: sendingWith(sent, false) };
		};
		return {
			handOver: () => {
				if (done) return [];
				done = true;
				write(
					end((job) => {
						jobs.delete(job.chip.id);
						return undefined;
					}),
				);
				return sent.map(({ chip, file }) => ({ chip, file }));
			},
			back: () => {
				if (done) return;
				done = true;
				let failures = false;
				const next = end((job, state) => {
					if (state?.kind !== "failed") return pendingOf(job);
					failures = true;
					return state;
				});
				write({ ...next, ...(failures ? { failedDismissed: false } : {}) });
			},
		};
	};
	/** A job held (`hold`) or uploading at once with `through`. */
	const take = (files: readonly File[], through: AttachThrough | undefined): readonly UploadChip[] => {
		const taken = files.filter((file) => file.size <= ATTACH_MAX);
		const over = files.filter((file) => file.size > ATTACH_MAX).map((file) => file.name);
		if (over.length > 0) write({ leftOut: [...data().leftOut, ...over] });
		let states = data().states;
		const chips = taken.map((file) => {
			// The editor's id of the chip: a key within the draft, never stored.
			const chip: UploadChip = { kind: "upload", id: crypto.randomUUID(), label: file.name };
			const job: Job = {
				chip,
				file,
				// Its name only: `through` (the parts' report) holds their current code.
				part: through === undefined ? undefined : { part: through.part, plugin: through.plugin },
				abort: undefined,
				settled: Promise.resolve(),
			};
			jobs.set(chip.id, job);
			if (through === undefined) states = { ...states, [chip.id]: pendingOf(job) };
			else start(job, through.attach);
			return chip;
		});
		if (through === undefined && chips.length > 0) write({ states });
		return chips;
	};
	const unfollow = () => {
		followers -= 1;
		if (followers > 0) return;
		stopFollowing?.();
		stopFollowing = undefined;
	};
	return {
		subscribe: handle.subscribe,
		state: (id) => data().states[id],
		notices: () => said().notices,
		waiting: () => said().waiting,
		follow: () => {
			followers += 1;
			if (followers === 1) stopFollowing = store.subscribe(follow);
			return unfollow;
		},
		attach: (files, through) => take(files, through),
		hold: (files) => take(files, undefined),
		retry: (now) => {
			for (const job of jobs.values()) {
				const id = job.chip.id;
				const state = data().states[id];
				if (waitedOn(id) || job.part === undefined || state?.kind !== "failed") continue;
				const part = now(job.part);
				// Its part loads (a new generation of its code): the failure stays as it was until it reports.
				if (part?.kind === "loading") continue;
				if (part?.kind === "attach") start(job, part.attach);
				else if (!saysGone(state.why))
					write({
						states: withState(id, { ...state, why: messages.message("uploadGone", state.name) }),
						failedDismissed: false,
					});
			}
		},
		dismissFailed: () => write({ failedDismissed: true }),
		dismissLeftOut: () => {
			if (data().leftOut.length > 0) write({ leftOut: [] });
		},
		dismissStranded: () => write({ strandedSend: false }),
		dismissUnheld: () =>
			write({
				unheldClosed: Object.entries(data().states).flatMap(([id, state]) => (neverHad(id, state) ? [id] : [])),
			}),
		sending: (message) => {
			const sent: Job[] = [];
			let stranded = false;
			for (const segment of message) {
				if (typeof segment === "string" || segment.kind !== "upload") continue;
				const job = jobs.get(segment.id);
				if (job === undefined) stranded = true;
				else sent.push(job);
			}
			// A chip whose upload this code doesn't run (a reload of the plugin): never its name sent as the file.
			if (stranded) {
				write({ strandedSend: true, unheldClosed: NO_IDS, failedDismissed: false });
				return STRANDED;
			}
			if (data().strandedSend === true) write({ strandedSend: false });
			if (sent.length === 0) return READY;
			// Held files (a composer outside a session holds every one): out of the draft until the send settles, failed
			// ones too (they go again), on their way from now on.
			if (sent.some((job) => job.part === undefined)) {
				let states = data().states;
				for (const job of sent)
					states = {
						...states,
						[job.chip.id]: { kind: "uploading", name: job.chip.label, sent: 0, size: job.file.size },
					};
				write({ states, sending: sendingWith(sent, true) });
				return { kind: "deferred", files: deferred(sent) };
			}
			if (sent.some((job) => data().states[job.chip.id]?.kind === "failed")) {
				// The notice stays, or comes back: the send didn't go because of it.
				write({ failedDismissed: false });
				return FAILED;
			}
			write({ sending: sendingWith(sent, true) });
			return { kind: "waiting", landed: landedOf(message, sent) };
		},
		adopt: (message, files, through) => {
			const sent = files.map(({ chip, file }): Job => {
				const job: Job = {
					chip,
					file,
					part: { part: through.part, plugin: through.plugin },
					abort: undefined,
					settled: Promise.resolve(),
				};
				jobs.set(chip.id, job);
				return job;
			});
			// Waited on before they start: the draft's follower never takes them for chips that left it.
			write({ sending: sendingWith(sent, true) });
			for (const job of sent) start(job, through.attach);
			return landedOf(message, sent);
		},
	};
}

/** `job`'s file held until a send gives it. */
function pendingOf(job: Job): UploadState {
	return { kind: "pending", name: job.chip.label, size: job.file.size };
}

/** Whether `why` already says the upload's part attaches no more (`retry`): a second retry writes nothing. */
function saysGone(why: UploadFailure): boolean {
	return typeof why !== "string" && why.namespace === messages.namespace && why.key === "uploadGone";
}

/** `message` with each upload chip that has a mention in `mentions` replaced by it. */
function withMentions(message: Message, mentions: ReadonlyMap<string, MentionChip>): Message {
	return message.map((segment) =>
		typeof segment === "string" || segment.kind !== "upload" ? segment : (mentions.get(segment.id) ?? segment),
	);
}

const READY: Sending = { kind: "ready" };

const FAILED: Sending = { kind: "failed" };

const STRANDED: Sending = { kind: "stranded" };
