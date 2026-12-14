// A draft's files from this browser (Max's Composer spec, "Files"): each one attached (pasted, dropped, picked) goes
// in as an upload chip at once and uploads at once through the composer's `Attach` (an `attach` part's), its progress
// shown on its chip; once landed the chip becomes its file's mention, in place, so a send carries it as any mention.
// A file over `ATTACH_MAX` is left out, said in one warning for all of them until closed or the next send. A failed
// upload turns its chip negative and is said above the field (Retry tries every failed one again); removing its chip
// (Backspace, an undo, a cut) cancels an upload under way. A send while files upload leaves the field at once and goes
// once they landed (`sending`): until then it lives only in the page, as any send not yet answered; a failure puts it
// back, its failed chip with it. A send holding a failed upload sends nothing. How each upload goes and the notices
// are data in a page slot per person and draft beside the draft's own (`Uploads`), so an upload goes on while its
// composer is away (another conversation shown, a pane closed) and lands into the draft; the uploads under way (the
// file, its abort, the send waiting on it) are the running code's own, per slot part. After a reload of the plugin an
// upload under way still lands into the draft and its chip shows how it went, but the new code can't cancel or retry
// it: it never had its file (accepted: a reload is a developer's act). A send holding such a chip sends nothing, as one
// holding a failed upload: the draft stays and a notice says to send once it landed or to remove it (never its name
// sent as the file). A page load ends every upload, and the draft read back has no upload chips.

import type { PersonId } from "@earendil-works/p4/v1";
import { type SlotHandle, type SlotValue, slotOf, useHost } from "@earendil-works/p4/v1/web";
import type { MentionChip } from "@earendil-works/p4/v1/web/mentions";
import type { Message, MessageChip, UploadChip } from "./chips.tsx";
import type { Attach } from "./contract.web.ts";
import type { DraftStore } from "./draft.ts";
import { transcriptPlugin } from "./plugin.ts";
import { transcriptWeb } from "./web-plugin.ts";

/** How an upload chip's file goes. */
export type UploadState =
	| { readonly kind: "uploading"; readonly sent: number; readonly size: number }
	| { readonly kind: "failed"; readonly why: string }
	| { readonly kind: "landed"; readonly mention: MentionChip };

/**
 * What the composer says above the field about the draft's uploads: those failed, the files left out (by name), and
 * after a send that couldn't go, the uploads the code before a reload started, still under way (by name).
 */
export type UploadNotices = {
	readonly failed: readonly { readonly name: string; readonly why: string }[];
	readonly leftOut: readonly string[];
	/** Optional: the notices the code before a reload of the plugin wrote have none. */
	readonly stranded?: readonly string[];
};

/**
 * How a send's uploads stand: none under way (`ready`), one failed or one this code doesn't run (the code before a
 * reload of the plugin started it: `stranded`; nothing is sent either way), or the send waits for them.
 */
export type Sending =
	| { readonly kind: "ready" }
	| { readonly kind: "failed" }
	| { readonly kind: "stranded" }
	/** `landed`: the message with its uploads as their mentions, or `undefined` once one failed (the send puts it back). */
	| { readonly kind: "waiting"; readonly landed: Promise<Message | undefined> };

/** One draft's uploads (see the file's head), for `useSyncExternalStore`. */
export type DraftUploads = {
	readonly subscribe: (changed: () => void) => () => void;
	/** How chip `id`'s upload goes; `undefined` for one this page doesn't have. */
	readonly state: (id: string) => UploadState | undefined;
	readonly notices: () => UploadNotices;
	/**
	 * Follows the draft's changes until the returned call (its composer's life): an upload whose chip left it is
	 * cancelled, a landed one's chip becomes its mention, a chip with no upload goes.
	 */
	readonly follow: () => () => void;
	/** Starts the uploads of `files` with `attach`: the chips to insert, in order (those over `ATTACH_MAX` left out). */
	readonly attach: (files: readonly File[], attach: Attach) => readonly UploadChip[];
	/** Tries every failed upload in the draft again. */
	readonly retry: () => void;
	/** Closes the failures' notice (their chips stay negative). */
	readonly dismissFailed: () => void;
	/** Closes the left-out files' notice. */
	readonly dismissLeftOut: () => void;
	/** Closes the notice of the uploads a send couldn't take. */
	readonly dismissStranded: () => void;
	/** At a send of `message`: how its uploads stand (see `Sending`). */
	readonly sending: (message: Message) => Sending;
};

/** The largest file attached from this browser (Max's spec): 25 MB. */
export const ATTACH_MAX = 25 * 1024 * 1024;

/** The uploads of `person`'s draft `draft`, over its store `store`: one per draft and running code. */
export function useDraftUploads(person: PersonId, draft: string, store: DraftStore): DraftUploads {
	// See `Uploads`: a part only ever holds an `UploadsData`, or nothing before its first upload.
	const handle = slotOf(useHost(), Uploads, `${UPLOADS}:${person}:${draft}`) as unknown as SlotHandle<
		UploadsData | undefined
	>;
	let uploads = made.get(handle);
	if (uploads === undefined) {
		uploads = draftUploads(handle, store);
		made.set(handle, uploads);
	}
	return uploads;
}

const UPLOADS = transcriptPlugin.id("uploads");

/**
 * How every draft's uploads go, by person and draft key. A landed upload's mention is JSON (its subject a JSON value
 * its type's schema checked), which its `unknown` subject hides from TypeScript: the slot is typed as any data, and
 * read as `UploadsData`.
 */
const Uploads = transcriptWeb.pageSlot<SlotValue>("uploads", { initial: undefined });

/** One draft's uploads as data: how each chip's upload goes, the files left out, and the notices they make. */
type UploadsData = {
	/** By chip id: the uploads this page has (under way, failed, or landed while a send waits on them). */
	readonly states: { readonly [chip: string]: UploadState };
	readonly leftOut: readonly string[];
	/** Whether the failures' notice was closed (until the next failure, or a send it stopped). */
	readonly failedDismissed: boolean;
	/**
	 * Whether a send stopped at an upload this code doesn't run (until closed or a send goes). Optional: the data the
	 * code before a reload wrote has none.
	 */
	readonly strandedSend?: boolean;
	readonly notices: UploadNotices;
};

const NO_STATES: UploadsData["states"] = {};

const NO_NOTICES: UploadNotices = { failed: [], leftOut: [], stranded: [] };

const NO_UPLOADS: UploadsData = { states: NO_STATES, leftOut: [], failedDismissed: false, notices: NO_NOTICES };

/** The uploads of the running code, by slot part: made again by new code after a reload of the plugin. */
const made = new WeakMap<SlotHandle<UploadsData | undefined>, DraftUploads>();

/** One upload under way: its chip, its file and how it is sent; `sending` while a send waits on it (out of the draft). */
type Job = {
	readonly chip: UploadChip;
	readonly file: File;
	readonly attach: Attach;
	abort: AbortController;
	/** Resolves once the current try landed or failed (never on an abort). */
	settled: Promise<void>;
	sending: boolean;
};

/** The uploads of the draft in `store`, their data in slot part `handle` (see the file's head). */
function draftUploads(handle: SlotHandle<UploadsData | undefined>, store: DraftStore): DraftUploads {
	const jobs = new Map<string, Job>();
	let followers = 0;
	let stopFollowing: (() => void) | undefined;
	const data = (): UploadsData => handle.read() ?? NO_UPLOADS;
	/** Upload chip `id`'s name: its job's, else the draft's chip's (an upload the code before a reload started). */
	const nameOf = (id: string): string => {
		const job = jobs.get(id);
		if (job !== undefined) return job.chip.label;
		const chip = store.read().value.find((segment) => typeof segment !== "string" && segment.id === id);
		return typeof chip === "object" && chip.kind === "upload" ? chip.label : id;
	};
	/**
	 * The notices the data makes: the failures no send waits on (unless closed), the files left out, and after a send
	 * that stopped at them the uploads under way this code doesn't run.
	 */
	const noticesOf = (next: Omit<UploadsData, "notices">): UploadNotices => {
		const failed = next.failedDismissed
			? []
			: Object.entries(next.states).flatMap(([id, state]) => {
					const job = jobs.get(id);
					return state.kind === "failed" && job?.sending !== true ? [{ name: nameOf(id), why: state.why }] : [];
				});
		const stranded =
			next.strandedSend === true
				? Object.entries(next.states).flatMap(([id, state]) =>
						state.kind === "uploading" && !jobs.has(id) ? [nameOf(id)] : [],
					)
				: [];
		return failed.length === 0 && next.leftOut.length === 0 && stranded.length === 0
			? NO_NOTICES
			: { failed, leftOut: next.leftOut, stranded };
	};
	/** Writes `next`, its notices made again (after a change they show). */
	const write = (next: Partial<Omit<UploadsData, "notices">>) => {
		const merged = { ...data(), ...next };
		handle.set({ ...merged, notices: noticesOf(merged) });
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
			if (job?.sending === true || shown.has(id)) continue;
			job?.abort.abort();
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
	const start = (job: Job) => {
		const abort = new AbortController();
		job.abort = abort;
		const id = job.chip.id;
		write({ states: withState(id, { kind: "uploading", sent: 0, size: job.file.size }) });
		let settled: () => void = () => {};
		job.settled = new Promise((resolve) => {
			settled = resolve;
		});
		const progress = (sent: number) => {
			if (abort.signal.aborted) return;
			const before = data();
			// A step of the bar: the notices stay as they are.
			handle.set({ ...before, states: withState(id, { kind: "uploading", sent, size: job.file.size }) });
		};
		job.attach.upload(job.file, progress, abort.signal).then(
			(result) => {
				if (abort.signal.aborted) return;
				if (result.kind === "failed") {
					write({ states: withState(id, { kind: "failed", why: result.why }), failedDismissed: false });
				} else {
					// The editor's id of the new chip: no stored id, a key within the draft.
					const mention: MentionChip = { ...result.mention, id: crypto.randomUUID() };
					if (job.sending) write({ states: withState(id, { kind: "landed", mention }) });
					else {
						jobs.delete(id);
						write({ states: withState(id, undefined) });
						replaced((chip) => (chip.id === id ? mention : chip));
					}
				}
				settled();
			},
			// Rejected only once aborted: the chip is gone, and nothing waits on it.
			() => {},
		);
	};
	/** `message` with `sent`'s chips as their mentions once all landed, else `undefined` (their uploads back in the draft). */
	const landedOf = async (message: Message, sent: readonly Job[]): Promise<Message | undefined> => {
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
		if (mentions.size < sent.length) {
			// Back to the draft's: the caller puts the message back before any change of the draft can follow.
			for (const job of sent) job.sending = false;
			write({});
			return undefined;
		}
		let states = data().states;
		for (const job of sent) {
			jobs.delete(job.chip.id);
			const { [job.chip.id]: _gone, ...others } = states;
			states = others;
		}
		write({ states: Object.keys(states).length === 0 ? NO_STATES : states });
		return message.map((segment) =>
			typeof segment === "string" || segment.kind !== "upload" ? segment : (mentions.get(segment.id) ?? segment),
		);
	};
	return {
		subscribe: handle.subscribe,
		state: (id) => data().states[id],
		notices: () => data().notices,
		follow: () => {
			followers += 1;
			if (followers === 1) stopFollowing = store.subscribe(follow);
			return () => {
				followers -= 1;
				if (followers > 0) return;
				stopFollowing?.();
				stopFollowing = undefined;
			};
		},
		attach: (files, attach) => {
			const taken = files.filter((file) => file.size <= ATTACH_MAX);
			const over = files.filter((file) => file.size > ATTACH_MAX).map((file) => file.name);
			if (over.length > 0) write({ leftOut: [...data().leftOut, ...over] });
			return taken.map((file) => {
				// The editor's id of the chip: a key within the draft, never stored.
				const chip: UploadChip = { kind: "upload", id: crypto.randomUUID(), label: file.name };
				const job: Job = {
					chip,
					file,
					attach,
					abort: new AbortController(),
					settled: Promise.resolve(),
					sending: false,
				};
				jobs.set(chip.id, job);
				start(job);
				return chip;
			});
		},
		retry: () => {
			for (const job of jobs.values()) if (!job.sending && data().states[job.chip.id]?.kind === "failed") start(job);
		},
		dismissFailed: () => write({ failedDismissed: true }),
		dismissLeftOut: () => {
			if (data().leftOut.length > 0) write({ leftOut: [] });
		},
		dismissStranded: () => write({ strandedSend: false }),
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
				write({ strandedSend: true, failedDismissed: false });
				return STRANDED;
			}
			if (data().strandedSend === true) write({ strandedSend: false });
			if (sent.length === 0) return READY;
			if (sent.some((job) => data().states[job.chip.id]?.kind === "failed")) {
				// The notice stays, or comes back: the send didn't go because of it.
				write({ failedDismissed: false });
				return FAILED;
			}
			for (const job of sent) job.sending = true;
			return { kind: "waiting", landed: landedOf(message, sent) };
		},
	};
}

function isUpload(segment: Message[number]): boolean {
	return typeof segment !== "string" && segment.kind === "upload";
}

const READY: Sending = { kind: "ready" };

const FAILED: Sending = { kind: "failed" };

const STRANDED: Sending = { kind: "stranded" };
