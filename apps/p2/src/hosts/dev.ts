// Dev controls: Chord's plugin watcher marks dirty plugins only; owners and agents explicitly choose when to apply
// changes (Reload), and a changed module of the running server asks for a restart.
import { randomUUID } from "node:crypto";
import { closeSync, constants, fstatSync, openSync, readFileSync } from "node:fs";
import { relative } from "node:path";
import type { Plugins } from "@earendil-works/chord/plugins";
import type { DevResult, DevStatus } from "../runtime/dev-protocol.ts";
import { processLogs } from "../runtime/logs.ts";
import { contentHash, type LoadedModules } from "./dev-modules.ts";

export type { DevStatus } from "../runtime/dev-protocol.ts";

/** A plugin file the adopted TUI bundle read: its plugin (named when the bundle was adopted) and its bytes' hash. */
export type TuiInput = { readonly plugin: string; readonly file: string; readonly hash: string };

/**
 * The dev state over `plugins.state` (dirty plugins, from Chord's marks: what runs of a server, worker or web facet
 * differs from disk; plugins added or removed), `tuiInputs` (a plugin whose files the adopted TUI bundle read hold
 * other bytes now: Chord builds no TUI facet, so they are compared here, by content, at each status read) and
 * `loadedModules` (server modules whose content changed: restart). `reload(names)` applies the named (default: dirty)
 * plugins through the app's `reload`.
 */
/** How often the loaded modules are checked for changes, at most (the restart notice). */
const LOADED_CHECK_MS = 1000;

export function devControl<T>(options: {
	readonly plugins: Plugins;
	readonly reload: (plugins: readonly string[]) => Promise<{ plugins: readonly string[]; value: T }>;
	readonly runtimeDirectory: string;
	readonly loadedModules?: LoadedModules;
	/** The plugins added or removed since the last reload: what a changed plugin set (`state.set`) names. */
	readonly setChanges: () => readonly string[];
	/** The plugin files the adopted TUI bundle read, each with its plugin and the hash of the bytes it read. */
	readonly tuiInputs?: () => readonly TuiInput[];
}) {
	let status: DevStatus = {
		revision: 0,
		phase: "idle",
		plugins: [],
		dirty: [],
		restartNeeded: false,
		restartFiles: [],
	};
	let active: Promise<T> | undefined;
	let closed = false;
	/** When the loaded modules were last checked for changes (`status`). */
	let loadedChecked = Number.NEGATIVE_INFINITY;
	/**
	 * The plugins whose files the adopted TUI bundle read hold other bytes now (or are gone, or no regular file): a
	 * terminal-only plugin too, which Chord does not discover.
	 */
	const tuiChanges = (): string[] => {
		const names = new Set<string>();
		for (const { plugin, file, hash } of options.tuiInputs?.() ?? []) {
			if (names.has(plugin)) continue;
			if (hashNow(file) !== hash) names.add(plugin);
		}
		return [...names];
	};
	const dirty = (): string[] => {
		const state = options.plugins.state.value;
		const set = state.set ? options.setChanges() : [];
		return [...new Set([...state.dirty, ...state.install, ...set, ...tuiChanges()])].sort();
	};
	const update = (change: Partial<DevStatus>, now: string[] = dirty()): void => {
		status = { ...status, ...change, revision: status.revision + 1, dirty: now };
	};
	const notify = (result: DevResult): void => {
		const message = processLogs.redactor.redact(result.message);
		update({
			phase: result.ok ? "ready" : "error",
			plugins: result.plugins ?? [],
			message,
			noticeId: randomUUID(),
			noticeTime: Date.now(),
		});
		console[result.ok ? "log" : "error"](`p2 dev: ${message}`);
	};
	return {
		status: (): DevStatus => {
			// Read once per status read: the TUI inputs are read and hashed for it.
			const now = dirty();
			if (!sameList(now, status.dirty)) update({}, now);
			// Poll content, not events: this also covers workspace sources, deletions and exact-content reverts. At most
			// once a second, whoever asks: every open owner page polls, and each check stats every loaded module.
			const at = Date.now();
			if (at - loadedChecked >= LOADED_CHECK_MS) {
				loadedChecked = at;
				const restartFiles = (options.loadedModules?.changed() ?? []).map((file) =>
					relative(options.runtimeDirectory, file),
				);
				if (!sameList(restartFiles, status.restartFiles))
					update({ restartNeeded: restartFiles.length > 0, restartFiles }, now);
			}
			return status;
		},
		notify,
		reload: async (requested?: readonly string[]): Promise<T> => {
			if (closed) throw new Error("Dev server is closing");
			if (active) {
				const error = new Error("A dev command is already running");
				notify({ ok: false, message: `Reload refused: ${error.message}` });
				throw error;
			}
			const names = requested?.length ? [...requested] : dirty();
			update({ phase: "reloading" });
			active = (async () => {
				try {
					const result = await options.reload(names);
					notify({
						ok: true,
						plugins: result.plugins,
						message: result.plugins.length ? `Reloaded ${result.plugins.join(", ")}` : "No dirty plugins",
					});
					return result.value;
				} catch (error) {
					notify({
						ok: false,
						plugins: names,
						message: `Reload refused: ${error instanceof Error ? error.message : String(error)}`,
					});
					throw error;
				}
			})();
			try {
				return await active;
			} finally {
				active = undefined;
			}
		},
		close: async (): Promise<void> => {
			closed = true;
			await active?.catch(() => {});
		},
	};
}

/** Whether two lists hold the same entries in the same order. */
function sameList(a: readonly string[], b: readonly string[]): boolean {
	return a.length === b.length && a.every((each, index) => each === b[index]);
}

/**
 * The hash of the bytes of the regular file at `file` now, as a bundle records its inputs'; `undefined` when there is
 * none (gone, no access, a pipe or a device): opened without blocking (a pipe put there does not wait for a writer)
 * and checked to be a regular file on that descriptor.
 */
function hashNow(file: string): string | undefined {
	let fd: number | undefined;
	try {
		fd = openSync(file, constants.O_RDONLY | constants.O_NONBLOCK);
		return fstatSync(fd).isFile() ? contentHash(readFileSync(fd)) : undefined;
	} catch {
		return undefined;
	} finally {
		if (fd !== undefined) closeSync(fd);
	}
}
