import type { Context } from "@earendil-works/chord/context";
import {
	type ExecutionEnv,
	type ExecutionError,
	err,
	FileError,
	type FileKind,
	type FileListEntry,
	type FileListing,
	type FileSearch,
	type FileSearchOptions,
	type ListFilesOptions,
	ok,
	type Result,
	type ShellExecOptions,
	type ShellExecResult,
} from "@earendil-works/pi-durable/env";
import { NodeExecutionEnv } from "@earendil-works/pi-durable/env/node";
import type { Connection } from "./connection.ts";
import { DaemonCommands } from "./daemon-commands.ts";
import { abortResult, toFileError } from "./errors.ts";
import { openFileSearchOver } from "./file-search.ts";

/** Kind bytes of `listFiles` records: `f`, `d`, `l`. */
const KINDS: Record<number, FileKind> = { 102: "file", 100: "directory", 108: "symlink" };

/**
 * `listFiles` of an absolute path through the daemon: fails with `not_supported` if the daemon does not list files
 * (a release before `listFiles`), so callers fall back to their own walk.
 */
export async function listFilesOver(
	connection: Connection,
	path: string,
	options: ListFilesOptions | undefined,
	context: Context,
): Promise<Result<FileListing, FileError>> {
	for (const key of ["maxEntries", "maxBytes", "timeoutMs"] as const) {
		const value = options?.[key];
		if (value !== undefined && (!Number.isSafeInteger(value) || value < 0)) {
			return err(new FileError("invalid", `${key} must be a non-negative safe integer`, path));
		}
	}
	const aborted = abortResult<FileListing>(context.abortSignal, path);
	if (aborted) return aborted;
	try {
		if (!(await connection.info(context.abortSignal)).features?.includes("listFiles")) {
			return err(new FileError("not_supported", "The pi-env daemon does not list files; update it", path));
		}
		const { json, payload } = await connection.request(
			"listFiles",
			// Fields left undefined are not sent; the daemon applies the defaults.
			{
				path,
				hidden: options?.hidden,
				gitignore: options?.gitignore,
				exclude: options?.exclude,
				maxEntries: options?.maxEntries,
				maxBytes: options?.maxBytes,
				timeoutMs: options?.timeoutMs,
			},
			context.abortSignal ? { signal: context.abortSignal } : {},
		);
		const afterAbort = abortResult<FileListing>(context.abortSignal, path);
		if (afterAbort) return afterAbort;
		// Records of a kind byte, the UTF-8 path, and a NUL.
		const entries: FileListEntry[] = [];
		const bytes = Buffer.from(payload.buffer, payload.byteOffset, payload.length);
		for (let start = 0; start < bytes.length; ) {
			const end = bytes.indexOf(0, start);
			if (end === -1) break;
			const kind = KINDS[bytes[start]!];
			if (kind !== undefined) entries.push({ path: bytes.toString("utf8", start + 1, end), kind });
			start = end + 1;
		}
		return ok({ entries, truncated: json.truncated === true });
	} catch (error) {
		return err(toFileError(error, path));
	}
}

export type LocalExecutionEnvOptions = ConstructorParameters<typeof NodeExecutionEnv>[0] & {
	/** A connection to this machine's daemon, `new Connection({ command: [localDaemon()] })`. */
	connection: Connection;
	/**
	 * Who runs `exec`'s commands: Node (the default), or the daemon, which ends everything a command started also on
	 * Windows, where Node can't (a job object per command; Node's `taskkill /T` misses processes whose parent exited).
	 */
	commands?: "node" | "daemon";
};

/**
 * `NodeExecutionEnv` with `listFiles` and `openFileSearch` through a pi-env daemon on the same machine, so local and
 * remote environments list files with the same code, and with `commands: "daemon"` its commands too. Everything else
 * is `NodeExecutionEnv`'s. The connection belongs to the caller, who closes it; several environments may share it.
 */
export class LocalExecutionEnv extends NodeExecutionEnv implements ExecutionEnv {
	readonly #connection: Connection;
	/** The daemon's commands, with `commands: "daemon"`. */
	readonly #commands: DaemonCommands | undefined;

	constructor(options: LocalExecutionEnvOptions) {
		const { connection, commands, ...node } = options;
		super(node);
		this.#connection = connection;
		this.#commands = commands === "daemon" ? new DaemonCommands(connection, node) : undefined;
	}

	async exec(
		command: string | readonly string[],
		options: ShellExecOptions | undefined,
		context: Context,
	): Promise<Result<ShellExecResult, ExecutionError>> {
		if (this.#commands === undefined) return super.exec(command, options, context);
		const cwd = options?.cwd || this.cwd;
		return this.#commands.exec(
			command,
			options,
			async () => {
				const resolved = await this.absolutePath(cwd, context);
				if (!resolved.ok) throw resolved.error;
				return resolved.value;
			},
			context,
		);
	}

	async cleanup(context: Context): Promise<void> {
		this.#commands?.cleanup();
		await super.cleanup(context);
	}

	async listFiles(
		path: string,
		options: ListFilesOptions | undefined,
		context: Context,
	): Promise<Result<FileListing, FileError>> {
		const resolved = await this.absolutePath(path, context);
		if (!resolved.ok) return resolved;
		return listFilesOver(this.#connection, resolved.value, options, context);
	}

	async openFileSearch(
		path: string,
		options: FileSearchOptions | undefined,
		context: Context,
	): Promise<Result<FileSearch, FileError>> {
		const resolved = await this.absolutePath(path, context);
		if (!resolved.ok) return resolved;
		return openFileSearchOver(this.#connection, resolved.value, options, context);
	}
}
