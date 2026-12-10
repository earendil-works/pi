// A draft's files from this browser (Max's Composer spec, "Files"): each one attached (pasted, dropped, picked) goes
// in as an upload chip at once and uploads at once through the composer's `Attach` (an `attach` part's), its progress
// shown on its chip; once landed the chip becomes its file's mention, in place, so a send carries it as any mention.
// A file over `ATTACH_MAX` is left out, said in one warning for all of them until closed or the next send. A failed
// upload turns its chip negative and is said above the field (Retry tries every failed one again); removing its chip
// (Backspace, an undo, a cut) cancels an upload under way. A send while files upload leaves the field at once and goes
// once they landed (`sending`): until then it lives only in the page, as any send not yet answered; a failure puts it
// back, its failed chip with it. A send holding a failed upload sends nothing. One store per person and draft, in page
// state beside the draft's own, so an upload goes on while its composer is away (another conversation shown, a pane
// closed) and lands into the draft; a page load ends every upload, and the draft read back has no upload chips.

import type { PersonId } from "@earendil-works/p4/v1";
import { usePageState } from "@earendil-works/p4/v1/web";
import type { MentionChip } from "@earendil-works/p4/v1/web/mentions";
import { useMemo } from "react";
import type { Message, MessageChip, UploadChip } from "./chips.tsx";
import type { Attach } from "./contract.web.ts";
import type { DraftStore } from "./draft.ts";
import { transcriptPlugin } from "./plugin.ts";

/** How an upload chip's file goes. */
export type UploadState =
	| { readonly kind: "uploading"; readonly sent: number; readonly size: number }
	| { readonly kind: "failed"; readonly why: string }
	| { readonly kind: "landed"; readonly mention: MentionChip };

/** What the composer says above the field about the draft's uploads: those failed, the files left out (by name). */
export type UploadNotices = {
	readonly failed: readonly { readonly name: string; readonly why: string }[];
	readonly leftOut: readonly string[];
};

/** How a send's uploads stand: none under way (`ready`), one failed (nothing is sent), or the send waits for them. */
export type Sending =
	| { readonly kind: "ready" }
	| { readonly kind: "failed" }
	/** `landed`: the message with its uploads as their mentions, or `undefined` once one failed (the send puts it back). */
	| { readonly kind: "waiting"; readonly landed: Promise<Message | undefined> };

/** One draft's uploads (see the file's head), for `useSyncExternalStore`. */
export type DraftUploads = {
	readonly subscribe: (changed: () => void) => () => void;
	/** How chip `id`'s upload goes; `undefined` for one this store doesn't have. */
	readonly state: (id: string) => UploadState | undefined;
	readonly notices: () => UploadNotices;
	/** Starts the uploads of `files` with `attach`: the chips to insert, in order (those over `ATTACH_MAX` left out). */
	readonly attach: (files: readonly File[], attach: Attach) => readonly UploadChip[];
	/** Tries every failed upload in the draft again. */
	readonly retry: () => void;
	/** Closes the failures' notice (their chips stay negative). */
	readonly dismissFailed: () => void;
	/** Closes the left-out files' notice. */
	readonly dismissLeftOut: () => void;
	/** At a send of `message`: how its uploads stand (see `Sending`). */
	readonly sending: (message: Message) => Sending;
};

/** The largest file attached from this browser (Max's spec): 25 MB. */
export const ATTACH_MAX = 25 * 1024 * 1024;

/** The uploads of `person`'s draft `draft`, over its store `store`. */
export function useDraftUploads(person: PersonId, draft: string, store: DraftStore): DraftUploads {
	const key = `${UPLOADS}:${person}:${draft}`;
	// Each mount makes one (cheap: it subscribes to nothing until a file comes); page state keeps the first.
	const made = useMemo(() => draftUploads(store), [store]);
	return usePageState(key, made)[0];
}

const UPLOADS = transcriptPlugin.id("uploads");

/** One upload: its chip, its file and how it is sent; `sending` while a send waits on it (out of the draft then). */
type Job = {
	readonly chip: UploadChip;
	readonly file: File;
	readonly attach: Attach;
	state: UploadState;
	abort: AbortController;
	/** Resolves once the current try landed or failed (never on an abort). */
	settled: Promise<void>;
	sending: boolean;
};

const NO_NOTICES: UploadNotices = { failed: [], leftOut: [] };

/** The uploads of the draft in `store` (see the file's head). */
function draftUploads(store: DraftStore): DraftUploads {
	const jobs = new Map<string, Job>();
	const subscribers = new Set<() => void>();
	let notices = NO_NOTICES;
	let leftOut: readonly string[] = [];
	let failedDismissed = false;
	/** Following the draft's changes from its first upload on (an undo may bring an upload's chip back any time). */
	let following = false;
	const notify = () => {
		for (const changed of subscribers) changed();
	};
	/** The notices made again (after a change they show), then every subscriber told. */
	const changed = () => {
		const failed = failedDismissed
			? []
			: [...jobs.values()].flatMap((job) =>
					!job.sending && job.state.kind === "failed" ? [{ name: job.chip.label, why: job.state.why }] : [],
				);
		notices = failed.length === 0 && leftOut.length === 0 ? NO_NOTICES : { failed, leftOut };
		notify();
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
		// Typing with no upload anywhere: nothing to look at.
		if (jobs.size === 0 && !value.some(isUpload)) return;
		const shown = new Set<string>();
		let stale = false;
		for (const segment of value) {
			if (typeof segment === "string" || segment.kind !== "upload") continue;
			shown.add(segment.id);
			const job = jobs.get(segment.id);
			if (job === undefined || job.state.kind === "landed") stale = true;
		}
		let gone = false;
		for (const [id, job] of jobs) {
			if (job.sending || shown.has(id)) continue;
			job.abort.abort();
			jobs.delete(id);
			gone = true;
		}
		if (stale)
			queueMicrotask(() =>
				replaced((chip) => {
					const state = jobs.get(chip.id)?.state;
					if (state === undefined) return undefined;
					if (state.kind !== "landed") return chip;
					jobs.delete(chip.id);
					return state.mention;
				}),
			);
		if (gone) changed();
	};
	const start = (job: Job) => {
		const abort = new AbortController();
		job.abort = abort;
		job.state = { kind: "uploading", sent: 0, size: job.file.size };
		let settled: () => void = () => {};
		job.settled = new Promise((resolve) => {
			settled = resolve;
		});
		const progress = (sent: number) => {
			if (abort.signal.aborted) return;
			job.state = { kind: "uploading", sent, size: job.file.size };
			notify();
		};
		job.attach.upload(job.file, progress, abort.signal).then(
			(result) => {
				if (abort.signal.aborted) return;
				if (result.kind === "failed") {
					job.state = { kind: "failed", why: result.why };
					failedDismissed = false;
					changed();
				} else {
					const mention: MentionChip = { ...result.mention, id: crypto.randomUUID() };
					job.state = { kind: "landed", mention };
					if (!job.sending) {
						jobs.delete(job.chip.id);
						replaced((chip) => (chip.id === job.chip.id ? mention : chip));
						changed();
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
		for (const job of sent) if (job.state.kind === "landed") mentions.set(job.chip.id, job.state.mention);
		if (mentions.size < sent.length) {
			// Back to the draft's: the caller puts the message back before any change of the draft can follow.
			for (const job of sent) job.sending = false;
			changed();
			return undefined;
		}
		for (const job of sent) jobs.delete(job.chip.id);
		changed();
		return message.map((segment) =>
			typeof segment === "string" || segment.kind !== "upload" ? segment : (mentions.get(segment.id) ?? segment),
		);
	};
	return {
		subscribe: (listener) => {
			subscribers.add(listener);
			return () => {
				subscribers.delete(listener);
			};
		},
		state: (id) => jobs.get(id)?.state,
		notices: () => notices,
		attach: (files, attach) => {
			const taken = files.filter((file) => file.size <= ATTACH_MAX);
			const over = files.filter((file) => file.size > ATTACH_MAX).map((file) => file.name);
			if (over.length > 0) leftOut = [...leftOut, ...over];
			const chips = taken.map((file) => {
				const chip: UploadChip = { kind: "upload", id: crypto.randomUUID(), label: file.name };
				const job: Job = {
					chip,
					file,
					attach,
					state: { kind: "uploading", sent: 0, size: file.size },
					abort: new AbortController(),
					settled: Promise.resolve(),
					sending: false,
				};
				jobs.set(chip.id, job);
				start(job);
				return chip;
			});
			if (chips.length > 0 && !following) {
				// Never stopped: the store lives as long as the draft's, in page state.
				store.subscribe(follow);
				following = true;
			}
			changed();
			return chips;
		},
		retry: () => {
			for (const job of jobs.values()) if (!job.sending && job.state.kind === "failed") start(job);
			changed();
		},
		dismissFailed: () => {
			failedDismissed = true;
			changed();
		},
		dismissLeftOut: () => {
			leftOut = [];
			changed();
		},
		sending: (message) => {
			const sent: Job[] = [];
			for (const segment of message) {
				if (typeof segment === "string" || segment.kind !== "upload") continue;
				const job = jobs.get(segment.id);
				if (job !== undefined) sent.push(job);
			}
			if (sent.length === 0) return READY;
			if (sent.some((job) => job.state.kind === "failed")) {
				// The notice stays, or comes back: the send didn't go because of it.
				failedDismissed = false;
				changed();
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
