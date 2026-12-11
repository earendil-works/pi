// `openFileSearch` through the daemon (`searchOpen`, `searchQuery`, docs/protocol.md): the walk and the ranking run in
// the daemon, next to the files; only the best matches of each query cross the connection.
import type { Context } from "@earendil-works/chord/context";
import {
	err,
	FileError,
	type FileSearch,
	type FileSearchMatch,
	type FileSearchOptions,
	type FileSearchResult,
	ok,
	type Result,
} from "@earendil-works/pi-durable/env";
import type { Connection } from "./connection.ts";
import { abortResult, toFileError } from "./errors.ts";

/**
 * A search of the absolute directory `path` through the daemon: fails with `not_supported` if the daemon cannot
 * search (a release before `searchOpen`).
 */
export async function openFileSearchOver(
	connection: Connection,
	path: string,
	options: FileSearchOptions | undefined,
	context: Context,
): Promise<Result<FileSearch, FileError>> {
	const maxEntries = options?.maxEntries;
	if (maxEntries !== undefined && (!Number.isSafeInteger(maxEntries) || maxEntries < 1)) {
		return err(new FileError("invalid", "maxEntries must be a positive safe integer", path));
	}
	const aborted = abortResult<FileSearch>(context.abortSignal, path);
	if (aborted) return aborted;
	try {
		if (!(await connection.info(context.abortSignal)).features?.includes("search")) {
			return err(new FileError("not_supported", "The pi-env daemon cannot search files; update it", path));
		}
		// Fields left undefined are not sent; the daemon applies the defaults.
		const { json, session } = await connection.request(
			"searchOpen",
			{ path, gitignore: options?.gitignore, exclude: options?.exclude, defer: options?.defer, maxEntries },
			context.abortSignal ? { signal: context.abortSignal } : {},
		);
		return ok(new RemoteFileSearch(connection, json.handle as number, session, path));
	} catch (error) {
		return err(toFileError(error, path));
	}
}

/** A search open in one daemon session: a lost connection ends it (queries then fail; open a new one). */
class RemoteFileSearch implements FileSearch {
	readonly #connection: Connection;
	readonly #handle: number;
	readonly #session: number;
	readonly #path: string;

	constructor(connection: Connection, handle: number, session: number, path: string) {
		this.#connection = connection;
		this.#handle = handle;
		this.#session = session;
		this.#path = path;
	}

	async query(
		text: string,
		options: { limit?: number } | undefined,
		context: Context,
	): Promise<Result<FileSearchResult, FileError>> {
		const aborted = abortResult<FileSearchResult>(context.abortSignal, this.#path);
		if (aborted) return aborted;
		try {
			const { json } = await this.#connection.request(
				"searchQuery",
				{ handle: this.#handle, query: text, limit: options?.limit },
				{ session: this.#session, ...(context.abortSignal ? { signal: context.abortSignal } : {}) },
			);
			// The daemon's reply (docs/protocol.md `searchQuery`).
			const matches = json.matches as FileSearchMatch[];
			return ok({
				matches,
				scanned: json.scanned as number,
				complete: json.complete === true,
				truncated: json.truncated === true,
			});
		} catch (error) {
			return err(toFileError(error, this.#path));
		}
	}

	async close(): Promise<void> {
		await this.#connection
			.request("close", { handle: this.#handle }, { session: this.#session })
			.catch(() => undefined);
	}
}
