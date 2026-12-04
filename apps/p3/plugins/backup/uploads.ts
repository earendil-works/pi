// The server's slot uploads for sessions' workers (`Uploads`, once per server): each `begin` opens the owner's target
// through `openChoice` (checked again at every upload: another machine may have gone offline since it was chosen),
// streams the slot's body to it through a `StreamedUpload`, and closes the target once the upload settled. The open
// uploads live in this object, by id, each reachable by its own session only; a session runs one upload at a time, so
// its `begin` drops one it abandoned. `SessionBackup` (`server.ts`) is the door: the session comes from the worker.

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
	type P3Principal,
	PluginError,
	str,
	type TableItem,
} from "@earendil-works/p3/v1";
import {
	Begun,
	CHUNK_BYTES,
	type ChosenTarget,
	CopyId,
	type CopyMeta,
	copyName,
	INVALID_TARGET,
	NO_TARGET,
	PutResult,
	UNREACHABLE,
} from "./contract.ts";
import { messages } from "./messages.ts";
import { BackupStore } from "./store.ts";
import { StreamedUpload } from "./streamed-upload.ts";
import { BackupTargets, type BackupTargetType, type OpenTarget, openChoice } from "./targets.ts";

/** The uploads of every session's slots, by session: `SessionBackup`'s methods with the session filled in. */
export const Uploads = local("backup.uploads", {
	version: 1,
	params: {},
	members: {
		begin: method(obj({ session: str(), after: int(), to: int(), archive: opt(bool()), copy: opt(CopyId) }), Begun),
		describe: method(obj({ session: str(), copy: CopyId, at: str() })),
		append: method(obj({ session: str(), upload: str(), bytes: bytes({ max: CHUNK_BYTES }) })),
		finish: method(obj({ session: str(), upload: str() }), PutResult),
		abort: method(obj({ session: str(), upload: str() })),
	},
});

/** An open upload and the target it writes to. */
type Open = { readonly upload: StreamedUpload; readonly target: OpenTarget };

/** Serves `Uploads` on `host`. */
export function serveUploads(host: FacetHost<P3Principal>): void {
	host.serve(Uploads, (_params, self) => {
		const store = self.get(BackupStore, {});
		const targets = self.registry(BackupTargets);
		const open = new Map<string, Open>();
		self.open(
			async () => open,
			(all) => {
				for (const { upload } of all.values()) upload.abort();
				all.clear();
			},
		);
		/** Drops upload `id`, failing the target's read so it writes nothing. */
		const drop = (id: string) => {
			open.get(id)?.upload.abort();
			open.delete(id);
		};
		/** The owner's target, open; refused with why when there is none or it does not open now. */
		const openTarget = (ctx: Ctx<P3Principal>) => openOwnersTarget(store.target.value, targets.value, ctx);
		/** Upload `id` of `session`: a session never reaches another's. */
		const of = (session: string, id: string): Open => {
			const found = open.get(id);
			if (found === undefined || found.upload.session !== session) throw invalid("args", "backup: no such upload");
			return found;
		};
		return {
			begin: async ({ session, after, to, archive, copy }, ctx) => {
				const target = await openTarget(ctx);
				for (const [id, earlier] of open) if (earlier.upload.session === session) drop(id);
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
				const id = randomUUID();
				open.set(id, { upload, target });
				upload.watch(() => drop(id));
				return { kind: "upload", upload: id };
			},
			append: async ({ session, upload, bytes: chunk }) => {
				await of(session, upload).upload.push(chunk);
				return null;
			},
			finish: ({ session, upload }) => {
				const found = of(session, upload);
				open.delete(upload);
				return found.upload.end();
			},
			abort: async ({ session, upload }) => {
				if (open.get(upload)?.upload.session === session) drop(upload);
				return null;
			},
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
 * The owner's target `choice`, open with the target types `types`; refused with why (`NO_TARGET`, `UNREACHABLE`,
 * `INVALID_TARGET`) when there is none or it does not open now. Opened again at every upload.
 */
export async function openOwnersTarget(
	choice: ChosenTarget | null,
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
