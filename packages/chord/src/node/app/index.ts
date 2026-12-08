// Chord v2's app kit (`@earendil-works/chord/app`; slice 13): `startServer` on the server and `startWorker` in a
// worker's entry, the start-data objects, sign-ins and the owner's sign-in, device pairing, the files of each host,
// export, import and delete per address, and the optional plugins (users, invites, ephemeral login).

export type { AppliedChanges } from "../plugins/index.ts";
export {
	type App,
	type AppApi,
	type AppError,
	type AppKind,
	type AppOptions,
	type AppPlugins,
	type AppTimeouts,
	type AppWorkerKind,
	type DataImportOptions,
	Server,
	startServer,
} from "./app.ts";
export { ARCHIVE_FORMAT, type ArchiveManifest } from "./archive.ts";
export { type EphemeralUser, ephemeralLoginFacet } from "./ephemeral.ts";
export {
	type FileInfo,
	Files,
	type FilesCaps,
	FilesFolder,
	type FileWrite,
	type FolderEntry,
	type FolderInfo,
	type FolderListing,
	filesFacet,
	type SpaceSummary,
} from "./files.ts";
export { copyFiles } from "./files-copy.ts";
export { AppInfo, appInfoFacet, WorkerInfo, workerInfoFacet } from "./info.ts";
export { inviteFacet } from "./invite.ts";
export { privateDirectory, privateStore } from "./layout.ts";
export { SIGN_IN_COOKIE, type SignInInfo, type SignInKind, SignIns } from "./sign-ins.ts";
export { defineUsers } from "./users.ts";
export { startWorker, type WorkerOptions } from "./worker.ts";
