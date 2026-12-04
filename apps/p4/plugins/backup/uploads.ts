// The server's slot uploads for sessions' workers (`Uploads`, once per server), and the one owner of every write of a
// session's slots at the target. Each session has a lane, one keyed queue: its `begin`s and the deletion's `drain`
// run in it one at a time, in call order; and at most one current upload, which stays the session's from its `begin`
// until its write settled, whatever ended it (`finish`, which marks it finishing and returns the target's answer;
// `abort` or the idle drop, which abort its body and wait for the target's write to fail and clean up). A `begin`, at
// its turn: refuses a session no longer in the World (`SESSION_GONE`), records it (`track`), ends the current upload's
// ownership (an abandoned one aborted, a finishing one published) and waits for its write to settle, then opens the
// owner's target (`openChoice`, checked at every upload) and streams the new slot's body through a `StreamedUpload`. So
// a replacement worker sees the old finish's slot, and two writes of a session never run at once. The deletion
// (`deletions.ts`) drains the lane before it deletes at the target: the removal commits before its `workspaceGone`, so
// every later `begin` is refused, and nothing that began before is still writing. A lane holding nothing leaves the
// map. `SessionBackup` (`server.ts`) is the door: the session comes from the worker.

import { randomUUID } from "node:crypto";
import {
	BACKGROUND_CONTEXT,
	bool,
	bytes,
	type Context,
	type Ctx,
	type FacetHost,
	int,
	invalid,
	local,
	type MessageData,
	method,
	obj,
	opt,
	type P4Principal,
	PluginError,
	type Static,
	str,
	type TableItem,
} from "@earendil-works/p4/v1";
import { Things } from "@earendil-works/p4/v1/server";
import {
	Begun,
	CHUNK_BYTES,
	CopyId,
	type CopyMeta,
	copyName,
	INVALID_TARGET,
	NO_TARGET,
	PutResult,
	SESSION_GONE,
	type TargetChoice,
	UNREACHABLE,
} from "./contract.ts";
import { messages } from "./messages.ts";
import { BackupStore } from "./store.ts";
import { StreamedUpload } from "./streamed-upload.ts";
import { BackupTargets, type BackupTargetType, type OpenTarget, openChoice } from "./targets.ts";

/** What `Uploads.begin` takes: `SessionBackup.begin`'s arguments with the session. */
const BeginArgs = obj({ session: str(), after: int(), to: int(), archive: opt(bool()), copy: opt(CopyId) });

/** The uploads of every session's slots, by session: `SessionBackup`'s methods with the session filled in. */
export const Uploads = local("backup.uploads", {
	version: 1,
	params: {},
	members: {
		begin: method(BeginArgs, Begun),
		describe: method(obj({ session: str(), copy: CopyId, at: str() })),
		append: method(obj({ session: str(), upload: str(), bytes: bytes({ max: CHUNK_BYTES }) })),
		finish: method(obj({ session: str(), upload: str() }), PutResult),
		abort: method(obj({ session: str(), upload: str() })),
		/**
		 * At its turn in session `session`'s lane: ends its current upload's ownership (an abandoned one aborted, a
		 * finishing one published) and resolves once its write settled. The deletion's first step.
		 */
		drain: method(obj({ session: str() })),
	},
});

/**
 * A session's current upload: its id and the upload; `finishing` once `finish` asked for its result (it can no longer
 * be aborted). It stays current until its write settled, whatever ended it.
 */
type Current = { readonly id: string; readonly upload: StreamedUpload; finishing: boolean };

/**
 * A session's lane: what it runs one at a time (`tail`, the last queued; `queued`, how many are queued or running) and
 * its current upload. A lane with nothing queued and no current upload leaves the map.
 */
type Lane = { tail: Promise<void>; queued: number; current: Current | undefined };

/** Serves `Uploads` on `host`. */
export function serveUploads(host: FacetHost<P4Principal>): void {
	host.serve(Uploads, (_params, self) => {
		const store = self.get(BackupStore, {});
		const things = self.get(Things, {});
		const targets = self.registry(BackupTargets);
		/** Each session's lane (see the file's head). */
		const lanes = new Map<string, Lane>();
		self.open(
			async () => lanes,
			(all) => {
				for (const { current } of all.values()) current?.upload.abort();
				all.clear();
			},
		);
		/** Removes session `session`'s lane once it holds nothing. */
		const release = (session: string, lane: Lane) => {
			if (lane.queued === 0 && lane.current === undefined && lanes.get(session) === lane) lanes.delete(session);
		};
		/** Runs `work` in session `session`'s lane once what was queued before it settled. */
		const inLane = <T>(session: string, work: (lane: Lane) => Promise<T>): Promise<T> => {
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
			if (!current.finishing) current.upload.abort();
			await current.upload.result.catch(() => {});
		};
		/** The owner's target, open; refused with why when there is none or it does not open now. */
		const openTarget = (ctx: Ctx<P4Principal>) => openOwnersTarget(store.target.value, targets.value, ctx);
		/** Session `session`'s current upload `id`, still taking chunks: a session never reaches another's. */
		const taking = (session: string, id: string): Current => {
			const current = lanes.get(session)?.current;
			if (current?.id !== id || current.finishing) throw invalid("args", "backup: no such upload");
			return current;
		};
		const begin = async (lane: Lane, slot: Static<typeof BeginArgs>, ctx: Ctx<P4Principal>): Promise<Begun> => {
			const { session, after, to, archive, copy } = slot;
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
			if (upload.answered) return { kind: "result", result: await upload.result };
			const current: Current = { id: randomUUID(), upload, finishing: false };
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
			return { kind: "upload", upload: current.id };
		};
		return {
			begin: (slot, ctx) => inLane(slot.session, (lane) => begin(lane, slot, ctx)),
			append: async ({ session, upload, bytes: chunk }) => {
				await taking(session, upload).upload.push(chunk);
				return null;
			},
			finish: ({ session, upload }) => {
				const current = taking(session, upload);
				current.finishing = true;
				return current.upload.end();
			},
			abort: async ({ session, upload }) => {
				const current = lanes.get(session)?.current;
				if (current?.id === upload && !current.finishing) current.upload.abort();
				return null;
			},
			drain: ({ session }) =>
				inLane(session, async (lane) => {
					await settle(lane);
					return null;
				}),
			describe: async ({ session, copy, at }, ctx) => {
				const target = await openTarget(ctx);
				try {
					// What it is a copy of and where it came from are the server's to say: the worker names only the copy.
					const meta: CopyMeta = { copyOf: session, reason: "diverged", from: target.device, at };
					await target.remote.putMeta(copyName(session, copy), meta, ctx);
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
