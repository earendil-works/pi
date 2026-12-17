// `Files { workspace, machine }` on the server: admitted by the machine rule for a person, live.
// Each call reaches the machine anew. The machine's daemon search is kept per object, which lingers a minute so typing
// pauses and a closed list keep it. A download's, a page's or an upload's address is signed in for its file only.

import {
	type Admission,
	type AdmitSelf,
	allow,
	type Context,
	type Ctx,
	constant,
	deny,
	type EpochMs,
	type FacetHost,
	forbidden,
	invalid,
	type P4Principal,
	type Reference,
	type Watchable,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { type MachineId, MachineV1 } from "@earendil-works/p4/v1/environments";
import { callerOfPrincipal, givesTo, placedFolder, Things } from "@earendil-works/p4/v1/server";
import {
	MachineConnections,
	type MachineHost,
	machineDenial,
	scratchRootOf,
} from "@earendil-works/p4/v1/server/environments";
import { SignIns } from "@earendil-works/p4/v1/server/sign-in";
import { attachTarget } from "./attachments.ts";
import { completeIn } from "./complete.ts";
import {
	type DownloadLasts,
	FILES_TEXT_MAX,
	type FileContent,
	type FileEntry,
	Files,
	type FoundEntry,
	type HomeRead,
} from "./contract.ts";
import { FileIndex } from "./file-index.ts";
import { isPage } from "./file-type.ts";
import { serveFolderListing } from "./folder-listing.ts";
import { messages } from "./messages.ts";
import { downloadPath, pagePath, uploadPath } from "./own.ts";
import { failureOf, must, placedFolderOn, placedIn, reached, realPathOn } from "./places.ts";
import { searchFiles } from "./search.ts";

/** How long a `Files` object outlives its last holder: its search kept over typing pauses and a closed `@` list. */
const LINGER_MS = 60_000;

/** Serves `Files` on `host`: for a person with Use on the machine in the workspace. */
export function serveFiles(host: FacetHost<P4Principal>): void {
	host.serve(
		Files,
		({ workspace, machine }, _principal, _admitted, self) => {
			const things = self.get(Things, {});
			const keep = self.registry(MachineConnections);
			const signIns = self.get(SignIns, {});
			const reach = (ctx: Context) => reached(things, keep.value, workspace, machine, ctx);
			const index = self.open(
				async () => new FileIndex(),
				(opened) => opened.close(),
			);
			// A Retry of the home's read: a new read.
			const asked = self.writable(0);
			return {
				home: self.follow(asked, async (_asked, _observer, ctx) => ({
					value: await homeOf(reach, ctx),
					detach: () => {},
				})),
				refresh: async () => {
					asked.set(asked.value + 1);
					return null;
				},
				folder: async ({ path }, ctx) => placedFolderOn(await reach(ctx), path, ctx),
				info: async ({ path }, ctx) => {
					const at = await reach(ctx);
					return entryOf(must(await at.env.fileInfo(await realPathOn(at, path, ctx), ctx)));
				},
				search: async ({ folder, query, only }, ctx) => {
					const at = await reach(ctx);
					const where = await realPathOn(at, folder, ctx);
					return (
						(await index.value.search(at, where, query, ctx, only)) ?? searchFiles(at, where, query, ctx, only)
					);
				},
				complete: async ({ folder, prefix }, ctx) => {
					const at = await reach(ctx);
					// The folder as the machine spells it comes back with the entries: the `@` chips' paths are built from it.
					const placedFolder = await placedFolderOn(at, folder, ctx);
					return { folder: placedFolder, ...(await completeIn(at, placedFolder, prefix, ctx)) };
				},
				read: async ({ path }, ctx) => {
					const at = await reach(ctx);
					return content(at, await realPathOn(at, path, ctx), ctx);
				},
				download: async ({ path, lasts }, ctx) => {
					const at = await reach(ctx);
					const file = must(await at.env.fileInfo(await realPathOn(at, path, ctx), ctx));
					if (file.kind !== "file") throw notFile(file.path);
					// The calling sign-in, not the object's principal: one object serves every sign-in of the person.
					return {
						url: await signedUrl(signIns, ctx.principal, downloadPath(workspace, machine, file.path), ctx, lasts),
					};
				},
				page: async ({ path }, ctx) => {
					const at = await reach(ctx);
					const file = must(await at.env.fileInfo(await realPathOn(at, path, ctx), ctx));
					if (file.kind !== "file") throw notFile(file.path);
					if (!isPage(file.name)) throw notPage(file.path);
					return {
						url: await signedUrl(signIns, ctx.principal, pagePath(workspace, machine, file.path), ctx, "hour"),
					};
				},
				entry: async ({ folder, name }, ctx) => {
					const at = await reach(ctx);
					const found = await at.env.fileInfo((await placedIn(at, folder, name, ctx)).path, ctx);
					if (found.ok) return { kind: "present", entry: entryOf(found.value) };
					// Only the machine's not-found is an absence: any other failure is the caller's to see.
					if (found.error.code !== "not_found") must(found);
					return ABSENT;
				},
				upload: async ({ folder, name }, ctx) => {
					const at = await reach(ctx);
					const { path } = await placedIn(at, folder, name, ctx);
					return { url: await signedUrl(signIns, ctx.principal, uploadPath(workspace, machine, path), ctx) };
				},
				attach: async ({ name }, ctx) => {
					const at = await reach(ctx);
					const { path } = await attachTarget(at, workspace, name, ctx);
					return { url: await signedUrl(signIns, ctx.principal, uploadPath(workspace, machine, path), ctx), path };
				},
			};
		},
		{ admit: admitUser, linger: LINGER_MS },
	);
	serveFolderListing(host, admitUser);
}

/** The machine's home folder, as its host gives it, placed, with its scratch root; or why not. */
async function homeOf(reach: (ctx: Context) => Promise<MachineHost>, context: Context): Promise<HomeRead> {
	try {
		const at = await reach(context);
		// The machine's home as its host gives it, placed at its connect (`MachineHost.home`: This device's is the server
		// option `home`, where a session with no folder starts), so it is the keeper's home too.
		return { kind: "found", home: at.home, scratch: await scratchRootOn(at, context) };
	} catch (error) {
		context.abortSignal?.throwIfAborted();
		return failureOf(error);
	}
}

/**
 * The folder `at`'s scratch folders go in (`scratchRootOf`), placed as the keeper places each one it makes; as the host
 * gives it while none was made (nothing there to place).
 */
async function scratchRootOn(at: MachineHost, context: Context): Promise<string> {
	const root = scratchRootOf(at);
	const placed = await placedFolder(at.env, root, context);
	return placed.ok ? placed.value : root;
}

/** An entry as a machine lists it. */
export type Listed = {
	readonly name: string;
	readonly path: string;
	readonly kind: FileEntry["kind"];
	readonly size: number;
	readonly mtimeMs: number;
};

/** `listed` as Files answers it: its time in whole milliseconds. */
export function entryOf(listed: Listed): FileEntry {
	const { name, path, kind, size } = listed;
	// A machine's time in milliseconds, made whole: a time.
	return { name, path, kind, size, modified: Math.max(0, Math.floor(listed.mtimeMs)) as EpochMs };
}

/** A name confirmed absent: one value. */
const ABSENT: FoundEntry = { kind: "absent" };

/** Decodes UTF-8 strictly: a file that isn't is downloaded. */
const UTF8 = new TextDecoder("utf-8", { fatal: true });

/** File `path`'s content: its text when it is UTF-8 without NUL of at most `FILES_TEXT_MAX` bytes, else its size. */
async function content(at: MachineHost, path: string, context: Context): Promise<FileContent> {
	const reader = must(await at.env.openBinaryReader(path, { noFollow: true }, context));
	try {
		const { size } = must(await reader.info(context));
		if (size > FILES_TEXT_MAX) return { kind: "download", size };
		const bytes = must(await reader.read(0, size, context));
		if (bytes.includes(0)) return { kind: "download", size };
		try {
			return { kind: "text", text: UTF8.decode(bytes), size };
		} catch {
			return { kind: "download", size };
		}
	} finally {
		await reader.close(context);
	}
}

/**
 * Address `path` signed in as `principal`'s sign-in, lasting as `lasts` says (`once` when left out), refused for a
 * caller signed in otherwise: a link carries no bearer token.
 */
async function signedUrl(
	signIns: Reference<typeof SignIns>,
	principal: P4Principal | undefined,
	path: string,
	ctx: Ctx<P4Principal>,
	lasts?: DownloadLasts,
): Promise<string> {
	if (principal?.kind !== "person" || principal.signIn === undefined) {
		throw forbidden("files: a transfer needs a sign-in", { message: messages.message("noSignIn") });
	}
	return (await signIns.urlToken({ signIn: principal.signIn, path, ...(lasts === undefined ? {} : { lasts }) }, ctx))
		.url;
}

/** The refusal of a path that is no file. */
function notFile(path: string) {
	return invalid("args", `files: ${path} is no file`, { message: messages.message("notFile") });
}

/** The refusal of a page that isn't HTML. */
function notPage(path: string) {
	return invalid("args", `files: ${path} is no page`, { message: messages.message("notPage") });
}

/** The admission of a person the machine rule lets in: one value, so an unchanged one re-admits nobody. */
const ADMITTED: Admission<Record<string, never>> = allow({});

/** The denial of anyone but a person: Files is for people (agents work with their tools). */
const NOT_A_PERSON: Admission<never> = deny("files: Files is for people");

/**
 * `Files`' admission: a person to whom the machine rule gives the machine in the workspace (Use), live; else denied
 * with the rule's message. An answer on a thing that is no machine is none.
 */
function admitUser(
	{ workspace, machine }: { readonly workspace: WorkspaceId; readonly machine: MachineId },
	principal: P4Principal,
	self: AdmitSelf,
): Watchable<Admission<Record<string, never>>> {
	const caller = callerOfPrincipal(principal);
	if (caller.kind !== "person") return constant(NOT_A_PERSON);
	return self.derive([givesTo(self, workspace, caller)], ([answers]) => {
		// `machine` is the caller's text: an inherited property of the answers is no answer.
		const answer = Object.hasOwn(answers, machine) ? answers[machine] : undefined;
		const denial = machineDenial(machine, caller, answer?.implements === MachineV1.name ? answer : undefined);
		return denial === undefined ? ADMITTED : deny(denial.text, denial.message);
	});
}
