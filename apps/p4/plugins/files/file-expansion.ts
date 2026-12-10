// The `file` mention type on the session's worker (ERNDL-710, target §6 "Mentions"): a mentioned file or folder read as
// a tool would read it. On the machine the conversation's tools run on, through the environment they get now
// (`ExpandAt.tools`: the conversation's location on a machine held with Work now, its reference live), so a mention
// reads exactly what a tool could. On another machine, through the environment the agents get there (`ExpandAt.envAt`
// at the path's folder: a machine they hold with Work now), its block saying (`note`) that it lives on another machine
// than where the conversation's tools run and how to move there to use them (the machine's id in the block is one the
// agents work on, so it tells them nothing they may not know). Else unavailable, with no path and no content, saying why
// and what would make it readable: a machine the agents may not work on (a person can give them Work there), or no
// machine at all to read with. What the model reads, its path resolved on that machine first (a link to a folder is the
// folder, to a file the file): a folder's entries (folders first, by name, `FOLDER_NAMES` of them); an image (PNG,
// JPEG, GIF, WebP by its bytes, whatever its name; at most `IMAGE_MAX`) as one image block, which the harness fits to
// the model; a text file's start, within the mention's budget of bytes and lines, saying where it stopped; of a binary
// file only its size (the opened file's); a path the machine doesn't find fails with a fixed reason.

import { posix } from "node:path";
import { agentTool, type Context, type FacetSelf, type FolderPath } from "@earendil-works/p4/v1";
import { SessionWorkspace } from "@earendil-works/p4/v1/sessions";
import type { ExecutionEnv } from "@earendil-works/p4/v1/worker";
import {
	type Availability,
	type Budget,
	type ExpandAt,
	type Expanded,
	type MentionTypeWorker,
	mentionExpander,
} from "@earendil-works/p4/v1/worker/mentions";
import { FileMention, type FileSubject } from "./file-mention.ts";

const READABLE: Availability = { kind: "readable" };
const UNAVAILABLE: Availability = { kind: "unavailable" };

/** Registers the `file` mention type's worker side (`FILE_EXPANDER`). */
export function fileMentionWorker(self: FacetSelf): void {
	mentionExpander(self, FileMention, FILE_EXPANDER);
}

/** What a mention read on another machine says (the model reads it): where it is, and how to use the tools there. */
export const ELSEWHERE =
	"it lives on another machine than where this conversation's tools run; to use your tools on it, move your " +
	`location there with ${agentTool(SessionWorkspace.name, "edit")}`;

/**
 * The `file` mention type's worker side: readable on the conversation's tools' machine, read through their
 * environment, or on another machine the agents work on, read through theirs there (see the file's head).
 */
export const FILE_EXPANDER: MentionTypeWorker<FileSubject> = {
	available: async (subject, at, ctx) =>
		(await readerOf(subject, at, ctx)).kind === "unavailable" ? UNAVAILABLE : READABLE,
	expand: async (subject, at, budget, ctx) => {
		const reader = await readerOf(subject, at, ctx);
		if (reader.kind === "unavailable") return reader;
		const ids = [
			["machine", subject.machine],
			["path", subject.path],
		] as const;
		const attributes = reader.kind === "tools" ? ids : [...ids, ["note", ELSEWHERE] as const];
		return expandPath(reader.env, subject.path, attributes, budget, ctx);
	},
};

/**
 * What reads a subject: the conversation's tools' environment on its machine (`tools`), the agents' environment on
 * another machine they work on (`elsewhere`), or nothing, with why (`unavailable`).
 */
type Reader =
	| { readonly kind: "tools" | "elsewhere"; readonly env: ExecutionEnv }
	| { readonly kind: "unavailable"; readonly reason: string };

/** Why a mention is unavailable on a machine the agents may not work on (the model reads it). */
export const NO_WORK = "on a machine this session's agents may not work on; a person can give them Work there";

/** Why a mention is unavailable to a conversation with no machine for its tools, nor the agents' on its machine. */
export const NO_MACHINE = "this conversation has no machine to read it with";

/** What reads `subject` at `at` (see `Reader`): the conversation's tools first, then the agents' at its machine. */
async function readerOf(subject: FileSubject, at: ExpandAt, context: Context): Promise<Reader> {
	const tools = await at.tools(context);
	if (tools?.location.machine === subject.machine) return { kind: "tools", env: tools.env };
	// A checked subject's path is a full path (`FileSubject`), and so is its folder.
	const folder = posix.dirname(subject.path) as FolderPath;
	const env = await at.envAt({ machine: subject.machine, folder }, context);
	if (env !== undefined) return { kind: "elsewhere", env };
	return { kind: "unavailable", reason: tools === undefined ? NO_MACHINE : NO_WORK };
}

/**
 * What the model reads of `path` through `env`, within `budget`, in a block with `attributes`: the path resolved on
 * that machine first (a link to a folder is the folder, a link to a file the file), then read by what it is.
 */
async function expandPath(
	env: ExecutionEnv,
	path: string,
	attributes: Attributes,
	budget: Budget,
	context: Context,
): Promise<Expanded> {
	const real = await env.canonicalPath(path, context);
	if (!real.ok) return failedOf(real.error.code);
	const info = await env.fileInfo(real.value, context);
	if (!info.ok) return failedOf(info.error.code);
	if (info.value.kind === "directory") return folderOf(env, real.value, attributes, context);
	return fileOf(env, real.value, path, budget, attributes, context);
}

/** A failure of the machine's (`code`) as the model reads it: a fixed reason. */
function failedOf(code: string): Expanded {
	return { kind: "failed", reason: code === "not_found" ? NOT_FOUND : UNREADABLE };
}

/** The fixed reasons a file mention failed for: the model reads them. */
const NOT_FOUND = "not found on the machine";
const UNREADABLE = "the machine could not read it";

/** A `<mention>` block's attributes: the machine and the path, the ids the tools take; `note` read elsewhere. */
type Attributes = readonly (readonly [string, string])[];

/** How many of a folder's entries the model reads. */
export const FOLDER_NAMES = 200;

/** Folder `path`'s entries, folders first (with a `/`), by name, at most `FOLDER_NAMES`. */
async function folderOf(env: ExecutionEnv, path: string, attributes: Attributes, context: Context): Promise<Expanded> {
	const listed = await env.listDir(path, context);
	if (!listed.ok) return { kind: "failed", reason: UNREADABLE };
	const names = listed.value
		.map(({ name, kind }) => ({ name, folder: kind === "directory" }))
		.sort((a, b) => (a.folder !== b.folder ? (a.folder ? -1 : 1) : a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
		.map(({ name, folder }) => (folder ? `${name}/` : name));
	const shown = names.slice(0, FOLDER_NAMES);
	const text = shown.length === 0 ? "(empty folder)" : shown.join("\n");
	const left = names.length - shown.length;
	const content = [{ type: "text" as const, text }];
	if (left === 0) return { kind: "expanded", attributes, content };
	return { kind: "expanded", attributes, content, cut: `${left} more entries; list them with your tools (${path})` };
}

/** The largest image read whole (the harness fits it to the model): 20 MB. */
export const IMAGE_MAX = 20 * 1024 * 1024;

/** How many bytes of a file tell what image it is (WebP's signature ends at its 12th). */
const SIGNATURE_BYTES = 12;

/**
 * File `real` (resolved; `named` as mentioned, for the model's next read) as the model reads it: an image when its bytes
 * start as one (whatever its name), at most `IMAGE_MAX` and while the budget has an image; else its text. Its size is
 * the opened file's.
 */
async function fileOf(
	env: ExecutionEnv,
	real: string,
	named: string,
	budget: Budget,
	attributes: Attributes,
	context: Context,
): Promise<Expanded> {
	const opened = await env.openBinaryReader(real, undefined, context);
	if (!opened.ok) return failedOf(opened.error.code);
	const reader = opened.value;
	try {
		const info = await reader.info(context);
		if (!info.ok) return failedOf(info.error.code);
		const { size } = info.value;
		const head = await reader.read(0, Math.min(size, SIGNATURE_BYTES), context);
		if (!head.ok) return failedOf(head.error.code);
		const image = budget.images > 0 && size <= IMAGE_MAX ? imageType(head.value) : undefined;
		const bytes = await reader.read(0, image === undefined ? Math.min(size, budget.bytes) : size, context);
		if (!bytes.ok) return failedOf(bytes.error.code);
		if (image !== undefined)
			return {
				kind: "expanded",
				attributes,
				content: [{ type: "image", data: Buffer.from(bytes.value).toString("base64"), mimeType: image }],
			};
		return textOf(bytes.value, size, named, budget, attributes);
	} finally {
		await reader.close(context);
	}
}

/**
 * The image type `head` (a file's first bytes) starts as: PNG, JPEG, GIF or WebP, the types a model takes, by their
 * signatures (Durable's `read` decides by the bytes too; its detection isn't exported, so these four are checked here).
 */
function imageType(head: Uint8Array): string | undefined {
	const starts = (bytes: readonly number[], at = 0) => bytes.every((byte, index) => head[at + index] === byte);
	const ascii = (text: string) => [...text].map((char) => char.charCodeAt(0));
	if (starts([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "image/png";
	if (starts([0xff, 0xd8, 0xff])) return "image/jpeg";
	if (starts(ascii("GIF87a")) || starts(ascii("GIF89a"))) return "image/gif";
	if (starts(ascii("RIFF")) && starts(ascii("WEBP"), 8)) return "image/webp";
	return undefined;
}

/**
 * Text file `path`'s start, `bytes` of its `size`, within `budget`'s lines: as much as fits, never part of a character,
 * saying where it stopped and how to read on; of a file that is no UTF-8 text (a NUL, an invalid sequence), only its
 * size.
 */
function textOf(bytes: Uint8Array, size: number, path: string, budget: Budget, attributes: Attributes): Expanded {
	const decoded = textIn(bytes, bytes.length < size);
	if (decoded === undefined)
		return { kind: "expanded", attributes, content: [], cut: `a binary file of ${size} bytes; not shown` };
	const lines = decoded.split("\n");
	const shown = lines.slice(0, budget.lines).join("\n");
	const whole = bytes.length === size && lines.length <= budget.lines;
	const content = shown === "" ? [] : [{ type: "text" as const, text: shown }];
	if (whole) return { kind: "expanded", attributes, content };
	const count = Math.min(lines.length, budget.lines);
	return {
		kind: "expanded",
		attributes,
		content,
		cut: `the file goes on after line ${count}; read the rest with your read tool (${path})`,
	};
}

/**
 * `bytes` as UTF-8 text: its last incomplete character dropped when the file goes on (`more`); `undefined` for what is
 * no text (a NUL, or an invalid sequence).
 */
function textIn(bytes: Uint8Array, more: boolean): string | undefined {
	if (bytes.includes(0)) return undefined;
	try {
		// Streaming leaves a character the read cut in two out instead of failing on it.
		return new TextDecoder("utf-8", { fatal: true }).decode(bytes, { stream: more });
	} catch {
		return undefined;
	}
}
