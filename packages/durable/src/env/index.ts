import type { Context } from "@earendil-works/chord/context";

/** Result of a fallible operation. Expected failures are returned instead of thrown. */
export type Result<TValue, TError> = { ok: true; value: TValue } | { ok: false; error: TError };

export function ok<TValue, TError>(value: TValue): Result<TValue, TError> {
	return { ok: true, value };
}

export function err<TValue, TError>(error: TError): Result<TValue, TError> {
	return { ok: false, error };
}

export function getOrThrow<TValue, TError>(result: Result<TValue, TError>): TValue {
	if (!result.ok) throw result.error;
	return result.value;
}

export function getOrUndefined<TValue extends object, TError>(result: Result<TValue, TError>): TValue | undefined {
	return result.ok ? result.value : undefined;
}

export function toError(error: unknown): Error {
	if (error instanceof Error) return error;
	if (typeof error === "string") return new Error(error);
	try {
		return new Error(JSON.stringify(error));
	} catch {
		return new Error(String(error));
	}
}

export type FileKind = "file" | "directory" | "symlink";

export type FileErrorCode =
	| "aborted"
	| "not_found"
	| "permission_denied"
	| "not_directory"
	| "is_directory"
	| "invalid"
	| "not_supported"
	| "unknown";

export class FileError extends Error {
	public code: FileErrorCode;
	public path?: string;

	constructor(code: FileErrorCode, message: string, path?: string, cause?: Error) {
		super(message, cause === undefined ? undefined : { cause });
		this.name = "FileError";
		this.code = code;
		this.path = path;
	}
}

export type ExecutionErrorCode =
	| "aborted"
	| "timeout"
	| "shell_unavailable"
	| "spawn_error"
	| "callback_error"
	| "unknown";

export class ExecutionError extends Error {
	public code: ExecutionErrorCode;
	/** Spill file of a command that timed out or was aborted after its output crossed the spill thresholds. */
	public spillPath?: string;

	constructor(code: ExecutionErrorCode, message: string, cause?: Error) {
		super(message, cause === undefined ? undefined : { cause });
		this.name = "ExecutionError";
		this.code = code;
	}
}

export interface FileInfo {
	name: string;
	path: string;
	kind: FileKind;
	size: number;
	mtimeMs: number;
}

export interface TextLine {
	text: string;
	terminated: boolean;
}

export interface TextLineReader {
	readLine(context: Context): Promise<Result<TextLine | undefined, FileError>>;
	close(context: Context): Promise<void>;
}

/** Positional reads from one opened regular file; all calls see the same file even if its path is renamed. */
export interface BinaryReader {
	/** Metadata of the opened file, not of whatever its path names now. */
	info(context: Context): Promise<Result<FileInfo, FileError>>;
	/** Up to `length` bytes at `offset`; fewer only at end of file. */
	read(offset: number, length: number, context: Context): Promise<Result<Uint8Array, FileError>>;
	/**
	 * One pass over the file that locates lines `[startLine, endLine)` (`endLine` absent: to the end), 0-based, where line
	 * `k` starts after the `k`-th newline byte. Decoded sizes are those of the text `new TextDecoder().decode(file)` would
	 * produce for that range, so a byte-order mark at the start of the file is not counted.
	 */
	scanLines(options: { startLine: number; endLine?: number }, context: Context): Promise<Result<LineScan, FileError>>;
	close(context: Context): Promise<void>;
}

/** A file or directory to watch. It may be missing; creating it is a change. */
export interface WatchTarget {
	path: string;
	/** Watch everything below a directory, not only its entries. Symbolic links below it are not followed. */
	recursive?: boolean;
	/** Entries below `path` that are neither watched nor reported: names starting with `.`, or these names. */
	exclude?: { hidden?: boolean; names?: readonly string[] };
}

/**
 * What changed, tagged by `kind`:
 * - `paths`: something at or below each path may have changed (a directory path covers its whole subtree). Calls may be
 *   spurious; a change is never missed while the watcher is healthy.
 * - `overflow`: coverage was uncertain for a while (lost events, reconnect); rescan everything that is watched.
 * - `failed`: the watcher stopped with `error`, for example because the watched tree grew past the environment's limit;
 *   no calls follow.
 */
export type FileChange =
	| { readonly kind: "paths"; readonly paths: string[] }
	| { readonly kind: "overflow" }
	| { readonly kind: "failed"; readonly error: FileError };

export interface FileWatcher {
	/**
	 * `native`: changes are reported within about two seconds. `polling`: the environment compares snapshots, because
	 * the file system does not report changes reliably (network and FUSE file systems); a change undone between two
	 * snapshots can be missed.
	 */
	readonly mode: "native" | "polling";
	/** Stop watching; no `onChange` call starts after this resolves. Idempotent. */
	stop(context: Context): Promise<void>;
}

/** Where lines of a file are, as `BinaryReader.scanLines` found them. */
export interface LineScan {
	/** Newline bytes in the whole file; it has `newlines + 1` lines. */
	newlines: number;
	/**
	 * Byte range of the selected lines: from the start of the first to the end of the last, without the newline that
	 * ends it. A selection past the last line is empty at the end of the file.
	 */
	start: number;
	end: number;
	/** Where the first selected line ends: its newline, or the end of the file. */
	firstLineEnd: number;
	/** Where the last selected line starts. */
	lastLineStart: number;
	/** UTF-8 byte length of the decoded selection and of its first line. */
	selectedBytes: number;
	firstLineBytes: number;
}

/** Pages of one directory's entries. */
export interface DirReader {
	/**
	 * Up to `maxEntries` entries in the order the file system returns them, continuing where the previous call stopped.
	 * `done` marks the end; it may come with the last entries or with an empty page. An entry that disappears before its
	 * metadata is read is skipped, as are entries of unsupported kinds. After a failed or aborted call, close the reader.
	 */
	next(maxEntries: number, context: Context): Promise<Result<{ entries: FileInfo[]; done: boolean }, FileError>>;
	close(context: Context): Promise<void>;
}

/** What `FileSystem.listFiles` lists. */
export interface ListFilesOptions {
	/**
	 * Include names starting with `.` (on Windows also files with the hidden attribute); default true. Entries named
	 * `.git` are never listed.
	 */
	hidden?: boolean;
	/**
	 * Inside a git work tree, skip what git ignores: the `.gitignore` files of the directory, its subdirectories and its
	 * parents, `.git/info/exclude`, and the global excludes file; default true. Unlike `git ls-files`, a tracked file that
	 * matches an ignore rule is skipped too. Outside work trees, `.gitignore` files have no effect.
	 */
	gitignore?: boolean;
	/** Names of entries to skip with everything below them, such as `node_modules`. */
	exclude?: readonly string[];
	/** Most entries to list; default 50 000. */
	maxEntries?: number;
	/** Most bytes of the listing: each entry's UTF-8 path plus two; default 4 MiB, at most 15.9 MiB. */
	maxBytes?: number;
	/** Time after which the listing stops; default 10 000 ms. */
	timeoutMs?: number;
}

/** One entry of a `FileListing`. */
export interface FileListEntry {
	/** Relative to the listed directory, with `/` separators on every system. */
	path: string;
	/** A symbolic link is listed as such and not followed. */
	kind: FileKind;
}

export interface FileListing {
	/** Depth first, parents before their entries, siblings in byte order of their names. */
	entries: FileListEntry[];
	/** A bound in `ListFilesOptions` ended the listing early. */
	truncated: boolean;
}

/** What `FileSystem.openFileSearch` searches. */
export interface FileSearchOptions {
	/** As `ListFilesOptions.gitignore`; default true. Hidden entries are always searched. */
	gitignore?: boolean;
	/** Names of entries to skip with everything below them. */
	exclude?: readonly string[];
	/**
	 * Names of directories that are listed but read only once a query names them (`node_modules/`), such as
	 * dependencies and caches; `*.ext` matches a suffix (`*.app`). Directories the system hides by a flag (macOS's
	 * `~/Library`) are deferred too.
	 */
	defer?: readonly string[];
	/** Most entries the search holds; default 500 000. The walk reads shallow and visible directories first. */
	maxEntries?: number;
}

/** One match of a `FileSearch` query. */
export interface FileSearchMatch {
	/** Relative to the searched directory, with `/` separators on every system. */
	path: string;
	/** A symbolic link is not followed and counts as a file. */
	dir: boolean;
	/** UTF-16 offsets into `path` of the characters the query matched, ascending, for highlighting; absent for none. */
	marks?: number[];
}

export interface FileSearchResult {
	/** Best first. */
	matches: FileSearchMatch[];
	/** Entries the search holds so far. */
	scanned: number;
	/** The walk is over: later queries see no more entries. */
	complete: boolean;
	/** `maxEntries` ended the walk. */
	truncated: boolean;
}

/**
 * A fuzzy search below a directory (see `FileSystem.openFileSearch`): its walk runs in the background until it
 * completes or the search is closed; each query ranks what it found so far.
 */
export interface FileSearch {
	/**
	 * The best `limit` (default 20) entries for `text`: fzf-like matching of the path, files whose name matches first,
	 * then the best directory named exactly `text` above them. A `text` naming a directory before its last `/`
	 * (`src/ma`) is matched below that directory, whose part of the tree the walk then reads first; an empty rest lists
	 * the directory's own entries, directories first. Space-separated words and fzf's `'`, `^`, `$` and `!` apply.
	 */
	query(
		text: string,
		options: { limit?: number } | undefined,
		context: Context,
	): Promise<Result<FileSearchResult, FileError>>;
	close(context: Context): Promise<void>;
}

/** Portable filesystem capability. Operations return failures rather than throwing. */
export interface FileSystem {
	/**
	 * The file namespace: equal ids see the same files at the same paths, whatever their `cwd`. Every local Node
	 * environment shares one id; each container or remote host has its own.
	 */
	readonly id: string;
	cwd: string;
	absolutePath(path: string, context: Context): Promise<Result<string, FileError>>;
	joinPath(parts: string[], context: Context): Promise<Result<string, FileError>>;
	readTextFile(path: string, context: Context): Promise<Result<string, FileError>>;
	openTextLineReader(path: string, context: Context): Promise<Result<TextLineReader, FileError>>;
	readTextLines(
		path: string,
		options: { maxLines?: number } | undefined,
		context: Context,
	): Promise<Result<string[], FileError>>;
	readBinaryFile(path: string, context: Context): Promise<Result<Uint8Array, FileError>>;
	/**
	 * Open a regular file for bounded positional reads. A directory fails with `is_directory`, other non-regular files
	 * with `invalid`. With `noFollow`, a symbolic link as the final path component fails with `invalid` instead of being
	 * followed; earlier components are still resolved.
	 */
	openBinaryReader(
		path: string,
		options: { noFollow?: boolean } | undefined,
		context: Context,
	): Promise<Result<BinaryReader, FileError>>;
	writeFile(path: string, content: string | Uint8Array, context: Context): Promise<Result<void, FileError>>;
	appendFile(path: string, content: string | Uint8Array, context: Context): Promise<Result<void, FileError>>;
	/** Truncate or extend a file to exactly `size` bytes. */
	truncateFile(path: string, size: number, context: Context): Promise<Result<void, FileError>>;
	/** Flush file contents and metadata needed to retrieve them from an open file handle. */
	flushFile(path: string, context: Context): Promise<Result<void, FileError>>;
	/**
	 * Flush a directory's list of names to disk: files created, renamed or removed in it, and directories created in
	 * it, survive a power loss or an OS crash once this returns. This directory only, not its parents: a directory's
	 * own name lives in its parent, so a caller that created directories flushes each new one's parent too.
	 * `createDir` flushes nothing. A path that is no directory fails with `not_directory`.
	 *
	 * POSIX: the directory is opened read-only (with `O_DIRECTORY`) and fsynced. Windows: it is opened with write
	 * access (Windows flushes a handle only so) and flushed with `FlushFileBuffers`; CI showed this succeeds on NTFS,
	 * but no test there can show that a rename then survives a power loss.
	 */
	flushDir(path: string, context: Context): Promise<Result<void, FileError>>;
	renameFile(sourcePath: string, destinationPath: string, context: Context): Promise<Result<void, FileError>>;
	fileInfo(path: string, context: Context): Promise<Result<FileInfo, FileError>>;
	listDir(path: string, context: Context): Promise<Result<FileInfo[], FileError>>;
	/**
	 * Optional: the files, directories and symbolic links below a directory, at any depth, for indexes such as file
	 * completion. Symbolic links are not followed; other kinds of files are not listed; entries that cannot be read are
	 * skipped. See `ListFilesOptions` for hidden and ignored files and for the bounds. Fails with `not_supported` when
	 * the environment cannot list right now (an older remote daemon), so callers fall back to their own walk.
	 */
	listFiles?(
		path: string,
		options: ListFilesOptions | undefined,
		context: Context,
	): Promise<Result<FileListing, FileError>>;
	/**
	 * Optional: a fuzzy search for files and directories below a directory, for completion. Fails with `not_supported`
	 * when the environment cannot search right now (an older remote daemon).
	 */
	openFileSearch?(
		path: string,
		options: FileSearchOptions | undefined,
		context: Context,
	): Promise<Result<FileSearch, FileError>>;
	openDirReader(path: string, context: Context): Promise<Result<DirReader, FileError>>;
	/**
	 * Report changes to files and directories, for hosts that load resources from the environment. When the returned
	 * watcher exists, coverage is established: a host that watches before it loads cannot miss a change made during the
	 * load. See `FileChange` for what is reported and `FileWatcher.mode` for how reliably.
	 */
	watch(
		targets: readonly WatchTarget[],
		onChange: (change: FileChange) => void,
		context: Context,
	): Promise<Result<FileWatcher, FileError>>;
	canonicalPath(path: string, context: Context): Promise<Result<string, FileError>>;
	exists(path: string, context: Context): Promise<Result<boolean, FileError>>;
	createDir(
		path: string,
		options: { recursive?: boolean } | undefined,
		context: Context,
	): Promise<Result<void, FileError>>;
	remove(
		path: string,
		options: { recursive?: boolean; force?: boolean } | undefined,
		context: Context,
	): Promise<Result<void, FileError>>;
	createTempDir(prefix: string | undefined, context: Context): Promise<Result<string, FileError>>;
	createTempFile(
		options: { prefix?: string; suffix?: string } | undefined,
		context: Context,
	): Promise<Result<string, FileError>>;
	cleanup(context: Context): Promise<void>;
}

/** Spill the complete output to a temporary file once it exceeds either threshold. */
export interface ShellSpillOptions {
	afterBytes: number;
	/** Complete or partial lines. */
	afterLines: number;
}

export interface ShellExecResult {
	exitCode: number;
	/** Temporary file holding the complete raw output, when the spill thresholds were exceeded. */
	spillPath?: string;
}

export interface ShellExecOptions {
	cwd?: string;
	env?: Record<string, string>;
	inheritEnv?: boolean;
	timeout?: number;
	/**
	 * Every decoded chunk of stdout and stderr as it arrives, in arrival order, with the stream it came from: raw,
	 * unbounded, and unthrottled. Each stream is decoded separately, so a character split across chunks survives.
	 */
	onOutput?: (text: string, context: Context, info: ShellOutputInfo) => void;
	spill?: ShellSpillOptions;
	/**
	 * The caller keeps only this tail of the output, so the environment may omit output outside it and report the omission
	 * as `info.skipped`. Without it, every chunk is delivered.
	 */
	window?: ShellOutputWindow;
}

/**
 * The tail of the combined output a caller keeps, and how often it samples it. An environment that transfers output
 * over a slow link uses it to omit what the caller would drop anyway and to send no faster than the caller commits.
 */
export interface ShellOutputWindow {
	/** UTF-8 bytes of decoded text kept at the end of the output. */
	maxBytes: number;
	/** Lines kept at the end of the output. */
	maxLines: number;
	/** Minimum pause between the caller's samples of the output. */
	minIntervalMs: number;
	/** Each sample also pauses the caller in proportion to its size at this rate. */
	bytesPerSecond: number;
}

/**
 * Output an environment omitted, measured on the decoded text `onOutput` would have received: every U+FFFD counts as
 * three bytes, and no sanitizing is applied.
 */
/** The shape of `OutputSkip` from `@earendil-works/chord/output`, which `OutputBuffer.push()` accepts. */
export interface ShellOutputSkip {
	/** UTF-8 byte length of the omitted text. */
	bytes: number;
	/** Newlines (U+000A) in the omitted text. */
	newlines: number;
	/** Whether the omitted text ends with a newline. */
	endsWithNewline: boolean;
}

export interface ShellOutputInfo {
	stream: "stdout" | "stderr";
	/**
	 * Output omitted immediately before this chunk, only with `window`. The chunk then holds all output after the
	 * omission up to its end, and that is more than the window by at least one byte or one line: more than
	 * `window.maxBytes` bytes or more than `window.maxLines` newlines. So the omitted text can never be in the kept tail.
	 * The omission and such a chunk may span both streams in arrival order; `stream` then names the chunk's last stream.
	 * Callers that need the streams apart do not pass `window`.
	 */
	skipped?: ShellOutputSkip;
}

/** What `Shell.process` starts. */
export interface ShellProcessOptions {
	/** The program and its arguments, run directly without a shell. */
	argv: readonly string[];
	/** Where it runs; the environment's `cwd` by default. */
	cwd?: string;
	/** Added to the environment's variables. */
	env?: Record<string, string>;
	/** Its stdout, raw bytes in order. */
	onStdout: (bytes: Uint8Array) => void;
	/** Its stderr, raw bytes in order. */
	onStderr?: (bytes: Uint8Array) => void;
}

/** A program running with plain pipes. When it exits or is closed, what it started ends with it. */
export interface ShellProcess {
	/** Writes to its stdin, in order; dropped once stdin is closed or the program ended. */
	write(data: Uint8Array | string): void;
	/** Closes its stdin after what was written before. */
	closeStdin(): void;
	/** Kills it and what it started. */
	close(): void;
	/** Its exit code; rejects when it was lost (the environment's connection closed) and after `close()`. */
	readonly exited: Promise<number>;
}

export interface Shell {
	/**
	 * Run a command. A string runs through the environment's shell. An array runs `command[0]` directly with the rest
	 * as its arguments, without a shell, so they reach the program unparsed. Aborting the context or a timeout kills
	 * only this command's processes.
	 */
	exec(
		command: string | readonly string[],
		options: ShellExecOptions | undefined,
		context: Context,
	): Promise<Result<ShellExecResult, ExecutionError>>;
	/**
	 * Optional: start a long-running program that speaks a protocol on stdin and stdout (an MCP server), with plain
	 * pipes: nothing echoed, translated or merged. It runs until it exits or is closed; the context bounds only the
	 * start. Fails with `spawn_error` when the program or the folder is missing; with `unknown` when the environment can't
	 * start programs now (an older remote daemon).
	 */
	process?(options: ShellProcessOptions, context: Context): Promise<Result<ShellProcess, ExecutionError>>;
	/** Kill every command this environment still runs; for its owner's shutdown, never for one request. */
	cleanup(context: Context): Promise<void>;
}

export interface ExecutionEnv extends FileSystem, Shell {}

export { rangeDecoder, StreamDecoder, startsWithBom } from "./decode.ts";
export { LineScanner } from "./line-scan.ts";
