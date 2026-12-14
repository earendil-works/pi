// One step of the `@` path completion (`Files.complete`, ERNDL-710): a folder's entries best matching the start of a
// name, as a shell completes one folder at a time. The folder is opened and read once (`openDirReader`) within two
// bounds: at most `COMPLETE_ENTRIES` entries returned, and one cancellable deadline (`COMPLETE_MS`) from the open on,
// which also ends a read of entries the machine skips itself (a FIFO, a socket: the reader returns none of them, so
// only time bounds them); a reader opened after the deadline is closed. Its names are ranked on the composer's one
// scale (`rankLabel` of the prefix against each name; an empty prefix keeps every name). A link is resolved before the
// best are taken, the best ones only (`LINKS_MAX`, under the caller's context, outside the read's deadline: the read is
// what a large folder makes slow), so a link to a folder ranks as the folder it is: one leading nowhere (or to a path
// no answer carries) is left out, one to a folder is a folder (it can be gone into), any other a file, each with its
// target as the machine spells it. Dotted names (`dotted`) last unless the start typed is dotted itself, then by rank,
// folders first only among equals (a folder the typed start barely matches never goes before the file it names), the
// best `COMPLETE_MAX` answered. Never a walk: the person goes deeper by picking a folder, one step each.

import {
	awaitWithContext,
	BACKGROUND_CONTEXT,
	type Context,
	checkValue,
	resolvedPath,
	withCancel,
} from "@earendil-works/p4/v1";
import { rankLabel } from "@earendil-works/p4/v1/mentions";
import type { MachineHost } from "@earendil-works/p4/v1/server/environments";
import type { FilesCompleted } from "./contract.ts";
import { dotted } from "./dotted.ts";
import { PlacedFilePath } from "./file-mention.ts";
import { must } from "./places.ts";

/** How many of a folder's entries one step reads at most. */
export const COMPLETE_ENTRIES = 5_000;

/** How long one step reads its folder at most. */
export const COMPLETE_MS = 2_000;

/** How many entries one step answers. */
export const COMPLETE_MAX = 20;

/** How many links one step resolves at most: the best ones, so a folder of links costs no more than this. */
export const LINKS_MAX = 40;

/** Why a step's read ended when its deadline passed. */
const PAST_DEADLINE = new Error("files: the completion's deadline passed");

/** An entry ranked: its name, full path, kind as the folder lists it, score, and whether it goes last (dotted). */
type Ranked = {
	readonly name: string;
	readonly path: string;
	readonly kind: string;
	readonly score: number;
	readonly last: boolean;
};

/**
 * Folder `folder` (placed) on `at`: its entries best matching `prefix`, dotted ones last, then by rank (folders first
 * among equals), and whether the read was cut.
 */
export async function completeIn(
	at: MachineHost,
	folder: string,
	prefix: string,
	context: Context,
): Promise<Omit<FilesCompleted, "folder">> {
	const { context: bound, cancel } = withCancel(context);
	const timer = setTimeout(() => cancel(PAST_DEADLINE), COMPLETE_MS);
	try {
		const { ranked, partial } = await rankedIn(at, folder, prefix, bound, context);
		// Ordered already here, so the best entries are among those offered.
		ranked.sort(
			(a, b) =>
				Number(a.last) - Number(b.last) ||
				b.score - a.score ||
				(a.kind === b.kind ? 0 : a.kind === "directory" ? -1 : b.kind === "directory" ? 1 : 0) ||
				(a.name < b.name ? -1 : a.name > b.name ? 1 : 0),
		);
		const entries = await offered(at, ranked, context);
		return { entries, partial };
	} finally {
		clearTimeout(timer);
		cancel();
	}
}

/** How many entries one read of the folder asks the machine for. */
const READ_BATCH = 1000;

/**
 * Folder `folder`'s entries matching `prefix`, read until done, `COMPLETE_ENTRIES`, or `bound` ends (the deadline:
 * `partial`); the caller's cancellation (`caller`) throws.
 */
async function rankedIn(
	at: MachineHost,
	folder: string,
	prefix: string,
	bound: Context,
	caller: Context,
): Promise<{ readonly ranked: Ranked[]; readonly partial: boolean }> {
	const opening = at.env.openDirReader(folder, bound);
	let opened: Awaited<typeof opening>;
	try {
		opened = await awaitWithContext(opening, bound);
	} catch (error) {
		caller.abortSignal?.throwIfAborted();
		if (bound.abortSignal?.aborted !== true) throw error;
		// Past the deadline before the machine opened it: a reader that opens later is closed at once.
		void opening.then((late) => (late.ok ? late.value.close(BACKGROUND_CONTEXT) : undefined));
		return { ranked: [], partial: true };
	}
	if (!opened.ok && bound.abortSignal?.aborted === true) {
		caller.abortSignal?.throwIfAborted();
		return { ranked: [], partial: true };
	}
	const reader = must(opened);
	const ranked: Ranked[] = [];
	const last = !dotted(prefix);
	let read = 0;
	try {
		for (;;) {
			// At the bound, one more read tells a folder of exactly that many entries from a larger one.
			const asked = read >= COMPLETE_ENTRIES ? 1 : Math.min(READ_BATCH, COMPLETE_ENTRIES - read);
			let batch: Awaited<ReturnType<typeof reader.next>>;
			try {
				batch = await awaitWithContext(reader.next(asked, bound), bound);
			} catch (error) {
				caller.abortSignal?.throwIfAborted();
				if (bound.abortSignal?.aborted === true) return { ranked, partial: true };
				throw error;
			}
			if (!batch.ok && bound.abortSignal?.aborted === true) {
				caller.abortSignal?.throwIfAborted();
				return { ranked, partial: true };
			}
			const { entries, done } = must(batch);
			if (read >= COMPLETE_ENTRIES) return { ranked, partial: entries.length > 0 || !done };
			read += entries.length;
			for (const { name, path, kind } of entries) {
				const score = prefix === "" ? 1 : rankLabel(prefix, name);
				if (score > 0) ranked.push({ name, path, kind, score, last: last && dotted(name) });
			}
			if (done) return { ranked, partial: false };
		}
	} finally {
		// Closed whatever ended the read: not under the ended deadline.
		await reader.close(BACKGROUND_CONTEXT);
	}
}

/**
 * The best `COMPLETE_MAX` of `ranked` (best first) as offered, dotted ones last, then by rank (folders first among
 * equals): a link resolved before the best are taken (at most `LINKS_MAX` of them; one past that is left out, never
 * offered unresolved), left out when it leads nowhere, a folder when it leads to one. Every entry that ties the last
 * one taken is weighed too: a link resolved to a folder goes before the files it ties.
 */
async function offered(
	at: MachineHost,
	ranked: readonly Ranked[],
	context: Context,
): Promise<FilesCompleted["entries"]> {
	const chosen: {
		readonly name: string;
		readonly kind: "file" | "directory";
		readonly placed?: string;
		readonly score: number;
		readonly last: boolean;
	}[] = [];
	let links = 0;
	for (const entry of ranked) {
		// Full, and this one ranks below the last taken (`ranked` is in that order): nothing after it can go in.
		const cut = chosen[COMPLETE_MAX - 1];
		if (cut !== undefined && (entry.last !== cut.last || entry.score !== cut.score)) break;
		if (entry.kind !== "symlink") {
			chosen.push({ ...entry, kind: entry.kind === "directory" ? "directory" : "file" });
			continue;
		}
		if (links >= LINKS_MAX) continue;
		links += 1;
		const target = await linkTarget(at, entry.path, context);
		if (target !== undefined) chosen.push({ ...entry, ...target });
	}
	chosen.sort(
		(a, b) =>
			Number(a.last) - Number(b.last) ||
			b.score - a.score ||
			(a.kind === b.kind ? 0 : a.kind === "directory" ? -1 : 1) ||
			(a.name < b.name ? -1 : a.name > b.name ? 1 : 0),
	);
	return chosen
		.slice(0, COMPLETE_MAX)
		.map(({ name, kind, placed }) => ({ name, kind, ...(placed === undefined ? {} : { placed }) }));
}

/**
 * What link `path` leads to: a folder or a file, and its path as the machine spells it (its realpath, joined); or
 * `undefined` (nowhere).
 */
async function linkTarget(
	at: MachineHost,
	path: string,
	context: Context,
): Promise<{ readonly kind: "file" | "directory"; readonly placed: string } | undefined> {
	const real = await at.env.canonicalPath(path, context);
	if (!real.ok) return undefined;
	const info = await at.env.fileInfo(real.value, context);
	if (!info.ok) return undefined;
	// A realpath is full on its machine; one no answer can carry (a short link to a path past 4,096 characters) is left
	// out, as a link leading nowhere is.
	const placed = resolvedPath(real.value, "")!;
	if (checkValue(PlacedFilePath, placed) !== undefined) return undefined;
	return { kind: info.value.kind === "directory" ? "directory" : "file", placed };
}
