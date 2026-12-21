// The server's slot uploads for sessions' workers (`Uploads`, once per server): the one writer of sessions' slots.
// Each session has a lane, one keyed queue: its `begin`s and the deletion's `drain` run in it one at a time, in call
// order; and at most one current upload, the session's until its write settled, whatever ended it. A `begin` ends the
// current upload's ownership and waits for its write to settle before streaming the new slot, so a replacement worker
// sees the old finish's slot, and two writes of a session never run at once. The target is opened at every upload. A
// lane holding nothing leaves the map. `SessionBackup` is the door: the session comes from the worker.
//
// The deletion drains the lane before it deletes at the target: the removal commits before its `workspaceGone`, so
// every later `begin` is refused, and nothing that began before is still writing.

import {
	BACKGROUND_CONTEXT,
	bool,
	bytes,
	type Context,
	type Ctx,
	type FacetHost,
	int,
	invalid,
	type MessageData,
	method,
	obj,
	opt,
	type PiRoamPrincipal,
	PluginError,
	SessionId,
	type Static,
	str,
	type TableItem,
	uuidv7,
} from "@earendil-works/pi-roam/v1";
import { effectsOpen, type PutBatchResult, Things } from "@earendil-works/pi-roam/v1/server";
import { BackupKind, type BackupTargetId, type TargetChoice } from "./contract.ts";
import { messages } from "./messages.ts";
import {
	BACKUP_PAUSED,
	Begun,
	CHUNK_BYTES,
	CopyId,
	type CopyMeta,
	copyName,
	INVALID_TARGET,
	NO_TARGET,
	PutResult,
	SESSION_GONE,
	UNREACHABLE,
	UploadId,
} from "./own.ts";
import { backupPlugin } from "./plugin.ts";
import { BackupStore } from "./store.ts";
import { StreamedUpload } from "./streamed-upload.ts";
import { BackupTargets, type BackupTargetType, type OpenTarget, openChoice } from "./targets.ts";

/** What `Uploads.begin` takes: `SessionBackup.begin`'s arguments with the session. */
const BeginArgs = obj({ session: SessionId, after: int(), to: int(), archive: opt(bool()), copy: opt(CopyId) });

/** The uploads of every session's slots, by session: `SessionBackup`'s methods with the session filled in. */
export const Uploads = backupPlugin.local("uploads", {
	version: 1,
	params: {},
	members: {
		begin: method(BeginArgs, Begun),
		/** Writes copy `copy`'s metadata of the store named `name` at the target (a session's id, or the server's). */
		describe: method(obj({ name: str(), copy: CopyId, at: str() })),
		append: method(obj({ session: SessionId, upload: UploadId, bytes: bytes({ max: CHUNK_BYTES }) })),
		finish: method(obj({ session: SessionId, upload: UploadId }), PutResult),
		abort: method(obj({ session: SessionId, upload: UploadId })),
		/**
		 * At its turn in session `session`'s lane: ends its current upload's ownership (an abandoned one aborted, a
		 * finishing one published) and resolves once its write settled. The deletion's first step.
		 */
		drain: method(obj({ session: SessionId })),
	},
});

/**
 * A session's current upload: its id, the upload and the target it was begun for; `finishing` once `finish` asked for
 * its result (it can no longer be aborted). It stays current until its write settled, whatever ended it.
 */
type Current = {
	readonly upload: UploadId;
	readonly streamed: StreamedUpload;
	readonly target: BackupTargetId | undefined;
	finishing: boolean;
};

/**
 * A session's lane: what it runs one at a time (`tail`, the last queued; `queued`, how many are queued or running) and
 * its current upload. A lane with nothing queued and no current upload leaves the map.
 */
type Lane = { tail: Promise<void>; queued: number; current: Current | undefined };

/** Serves `Uploads` on `host`. */
export function serveUploads(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(Uploads, (_params, self) => {
		const store = self.get(BackupStore, {});
		const things = self.get(Things, {});
		const targets = self.registry(BackupTargets);
		// Uploads begin only while backup is on and a lock on it isn't being applied (`effectsOpen`).
		const open = effectsOpen(self, BackupKind.name);
		/** Whether uploads for `target` may run: backup on, no lock on it being applied, `target` the chosen one. */
		const active = (target: BackupTargetId | undefined) =>
			store.enabled.value && open.value && store.target.value?.target === target;
		/** Refuses an upload while backup is off or a lock on it is being applied, or once `target` isn't the chosen one. */
		const checkActive = (target: BackupTargetId | undefined) => {
			if (!active(target))
				throw refusal(BACKUP_PAUSED, "backup is off or its target changed", messages.message("pausedOff"));
		};
		/** Each session's lane (see the file's head). */
		const lanes = new Map<SessionId, Lane>();
		// Backup turned off (a lock's push among the ways), a lock on it being applied, or another target chosen: every
		// upload still taking chunks stops now, so no slot is published for a target or a switch that no longer allows it.
		const stopInactive = () => {
			for (const { current } of lanes.values())
				if (current !== undefined && !current.finishing && !active(current.target)) current.streamed.abort();
		};
		self.on(store.enabled, stopInactive);
		self.on(store.target, stopInactive);
		self.on(open, stopInactive);
		self.open(
			async () => lanes,
			(all) => {
				for (const { current } of all.values()) current?.streamed.abort();
				all.clear();
			},
		);
		/** Removes session `session`'s lane once it holds nothing. */
		const release = (session: SessionId, lane: Lane) => {
			if (lane.queued === 0 && lane.current === undefined && lanes.get(session) === lane) lanes.delete(session);
		};
		/** Runs `work` in session `session`'s lane once what was queued before it settled. */
		const inLane = <T>(session: SessionId, work: (lane: Lane) => Promise<T>): Promise<T> => {
			let lane = lanes.get(session);
			if (lane === undefined) {
				lane = { tail: Promise.resolve(), queued: 0, current: undefined };
				lanes.set(session, lane);
			}
			const own = lane;
			own.queued++;
			const run = own.tail.then(() => work(own));
			own.tail = run.then(
				() => {},
				() => {},
			);
			void own.tail.then(() => {
				own.queued--;
				release(session, own);
			});
			return run;
		};
		/**
		 * Ends the lane's current upload's ownership: one still taking chunks (abandoned) is aborted, a finishing one
		 * publishes; either way its write has settled when this resolves.
		 */
		const settle = async (lane: Lane) => {
			const current = lane.current;
			if (current === undefined) return;
			if (!current.finishing) current.streamed.abort();
			await current.streamed.result.catch(() => {});
		};
		/** The owner's target, open; refused with why when there is none or it does not open now. */
		const openTarget = (ctx: Ctx<PiRoamPrincipal>) => openOwnersTarget(store.target.value, targets.value, ctx);
		/**
		 * Session `session`'s current upload `upload`, still taking chunks: a session never reaches another's. One whose
		 * backup went off, or whose target isn't the chosen one any more, is stopped and refused.
		 */
		const taking = (session: SessionId, upload: UploadId): Current => {
			const current = lanes.get(session)?.current;
			if (current?.upload !== upload || current.finishing) throw invalid("args", "backup: no such upload");
			if (!active(current.target)) {
				current.streamed.abort();
				checkActive(current.target);
			}
			return current;
		};
		const begin = async (lane: Lane, slot: Static<typeof BeginArgs>, ctx: Ctx<PiRoamPrincipal>): Promise<Begun> => {
			const { session, after, to, archive, copy } = slot;
			// The target this upload is for, captured at its turn: checked again after every wait before the write.
			const chosen = store.target.value?.target;
			checkActive(chosen);
			// At its turn: a session removed meanwhile is refused (its removal commits before its `workspaceGone`, so a
			// begin after the deletion's drain never passes), and one that may upload is recorded first, so its deletion
			// always finds its backup.
			if ((await things.archivedOf({ workspaces: [session] }, ctx)).length === 0) {
				throw new PluginError(SESSION_GONE, "backup: the session is deleted", {
					message: messages.message("noSession"),
				});
			}
			await store.track({ session }, ctx);
			// The upload before: an abandoned one dropped, a finishing one's slot published, before the next write starts.
			await settle(lane);
			const target = await openTarget(ctx);
			try {
				checkActive(chosen);
			} catch (error) {
				await target.close(BACKGROUND_CONTEXT);
				throw error;
			}
			// The target's write runs under no caller's context: it outlives the call that began it.
			const upload = new StreamedUpload(session, (body) =>
				target.remote.putBatch(
					copyName(session, copy),
					after,
					to,
					target.device,
					body,
					BACKGROUND_CONTEXT,
					archive ? { archive } : {},
				),
			);
			const close = () => void target.close(BACKGROUND_CONTEXT);
			upload.result.then(close, close);
			await upload.ready;
			// Answered without the body (the slot is taken, the history ends elsewhere), or failed before asking for it.
			if (upload.answered) return { kind: "result", result: putResultOf(await upload.result) };
			// An upload's id is made here.
			const current: Current = { upload: uuidv7() as UploadId, streamed: upload, target: chosen, finishing: false };
			lane.current = current;
			const ended = () => {
				if (lane.current !== current) return;
				lane.current = undefined;
				release(session, lane);
			};
			upload.result.then(ended, ended);
			// A worker gone silent: its body is aborted; the upload stays current until its write failed and cleaned up.
			upload.watch(() => {
				if (!current.finishing) upload.abort();
			});
			return { kind: "upload", upload: current.upload };
		};
		return {
			begin: (slot, ctx) => inLane(slot.session, (lane) => begin(lane, slot, ctx)),
			append: async ({ session, upload, bytes: chunk }) => {
				await taking(session, upload).streamed.push(chunk);
				// Stopped while the chunk waited (backup went off meanwhile): refused, never taken as written.
				taking(session, upload);
				return null;
			},
			finish: async ({ session, upload }) => {
				const current = taking(session, upload);
				current.finishing = true;
				return putResultOf(await current.streamed.end());
			},
			abort: async ({ session, upload }) => {
				const current = lanes.get(session)?.current;
				if (current?.upload === upload && !current.finishing) current.streamed.abort();
				return null;
			},
			drain: ({ session }) =>
				inLane(session, async (lane) => {
					await settle(lane);
					return null;
				}),
			describe: async ({ name, copy, at }, ctx) => {
				const target = await openTarget(ctx);
				try {
					// What it is a copy of and where it came from are the server's to say: the worker names only the copy.
					const meta: CopyMeta = { copyOf: name, reason: "diverged", from: target.device, at };
					await target.remote.putMeta(copyName(name, copy), meta, ctx);
				} finally {
					await target.close(ctx);
				}
				return null;
			},
		};
	});
}

/**
 * The owner's target `choice` (the chosen one, or one the owner names: a restore's), open with the target types
 * `types`; refused with why (`NO_TARGET`, `UNREACHABLE`, `INVALID_TARGET`) when there is none or it does not open now.
 * Opened again at every upload.
 */
export async function openOwnersTarget(
	choice: TargetChoice | null,
	types: ReadonlyMap<string, TableItem<BackupTargetType>>,
	context: Context,
): Promise<OpenTarget> {
	if (choice === null) throw refusal(NO_TARGET, "no target chosen", messages.message("noTarget"));
	const opened = await openChoice(types, choice, context);
	if (opened.kind === "unreachable") throw refusal(UNREACHABLE, "target not reachable", opened.message);
	if (opened.kind === "invalid") throw refusal(INVALID_TARGET, "target unusable", opened.message);
	return opened.target;
}

/** Why an upload did not begin: `code` for the worker, `message` for the owner. */
function refusal(code: string, text: string, message: MessageData): PluginError {
	return new PluginError(code, `backup: ${text}`, { message });
}

/** A slot's result as `PutResult` says it: a slot taken names the device that wrote it, read back as one here. */
function putResultOf(result: PutBatchResult): PutResult {
	// The sync layer's result carries the device as text; it is the `DeviceId` the slot's writer stored.
	return result as PutResult;
}
