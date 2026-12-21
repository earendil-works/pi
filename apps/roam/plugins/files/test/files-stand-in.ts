// Files (`Files`, `contract.ts`) on a page stand-in's server, for the files plugin's page tests on stand-ins: one
// machine's files as an in-memory tree the test seeds and changes (`set`, `lock`), answering `home` (followed), `info`
// (through links), `folder`, `makeFolder` (the folders on its way made), `nearestFolder` (a file or dangling link
// nearest refused), `complete`, `search` (held back while the test says: `holdSearches`) and `read` as the real `Files`
// does, a folder's `FolderListing` (folders first, then by name, `FILES_PAGE` at first, More widening it, `refresh`
// reading it again; through `test/folder-stand-in.ts`) and a shown path's `FileShown`. It refuses as the machine does
// (`places.ts`): a path not there "This file or folder isn't here.", a folder it can't read in the machine's words; a
// listing's or a shown path's failure as its value (`failureOf`), as the real ones answer it. Every call of `Files` is
// recorded in the page's `log.calls` as it is made, each folder read in `asked`. The person is admitted unless `denied`
// (no Use on the machine there), as the machine rule says, and reaches the machine as `reach` says (`access`: Use, else
// Read of the folders named, `info` and a shown path then refusing a path leading outside them as `Files` does; its
// other refusals of such a path are `Files`' own tests'). What it answers is seeded: the machine's real reading (links,
// permissions, encodings, a step's ranking and bounds) is `Files`' own tests'.

import {
	allow,
	constant,
	defineFacet,
	deny,
	type EpochMs,
	type FolderPath,
	forbidden,
	invalid,
	memberNames,
	pathBelow,
	Translations,
} from "@earendil-works/pi-roam/v1";
import { rankLabel } from "@earendil-works/pi-roam/v1/mentions";
import type { StandIn, StandInCall } from "@earendil-works/pi-roam/v1/testing/page";
import { servedFolders } from "../../../test/folder-stand-in.ts";
import { type FileEntry, FileShown, Files, type FilesFound, type FilesReach, type ShownEntry } from "../contract.ts";
import { messages } from "../messages.ts";
import { failureOf } from "../places.ts";

/**
 * The files plugin's words alone, as its page facet (`facets` of `pageStandIns`): a component of the plugin's drawn
 * without the plugin's whole page facet, whose parts other plugins' registries take.
 */
export const FILES_WORDS = {
	name: "files",
	facet: defineFacet((_host, self) => {
		self.contribute(Translations, messages.translations);
	}),
};

/** The refusal of a path not there, as the machine's `not_found` reads. */
const notFound = (path: string) =>
	invalid("args", `files: no such file or folder: ${path}`, { message: messages.message("notFound") });

/** The refusal of a failure in the machine's own words (`detail`). */
const failed = (detail: string) => invalid("args", `files: ${detail}`, { message: messages.message("failed", detail) });

/** `implementation` with each of `Files`' methods recording its call (`params`, its arguments) as it is made. */
function recorded<T extends object>(
	calls: { record(call: StandInCall): void },
	params: StandInCall["params"],
	implementation: T,
): T {
	const methods = new Set<string>(memberNames(Files).methods);
	return Object.fromEntries(
		Object.entries(implementation).map(([name, member]) => [
			name,
			methods.has(name)
				? (args: unknown, ...rest: unknown[]) => {
						calls.record({ contract: Files.name, params, method: name, args });
						return (member as (...all: unknown[]) => unknown)(args, ...rest);
					}
				: member,
		]),
	) as T;
}

/** Use of the machine: a reader reaching it anywhere. */
const USE: FilesReach = { kind: "use" };

/** A node of the tree: a file (its text), a folder (unreadable when `locked`), or a link to a full path. */
export type FakeNode =
	| { readonly kind: "file"; readonly text?: string }
	| { readonly kind: "directory"; readonly locked?: boolean }
	| { readonly kind: "symlink"; readonly target: string };

/** A machine's files as a stand-in serves them (see the file's head). */
export class FakeFiles implements StandIn {
	readonly home: string;
	readonly #nodes = new Map<string, FakeNode>();
	#denied: boolean;
	readonly #reach: FilesReach;

	/** A tree with `home` (a folder) and `nodes` by full path; the root and the folders above each path are made. */
	constructor(
		home: string,
		nodes: Readonly<Record<string, FakeNode>>,
		options: { readonly denied?: boolean; readonly reach?: FilesReach } = {},
	) {
		this.home = home;
		this.#denied = options.denied ?? false;
		this.#reach = options.reach ?? USE;
		this.#nodes.set("/", { kind: "directory" });
		this.set(home, { kind: "directory" });
		for (const [path, node] of Object.entries(nodes)) this.set(path, node);
	}

	/** What a search waits for before it answers, while the test holds the searches. */
	#held: Promise<void> | undefined;

	/** Holds every search from now on: none answers before the function this answers is called. */
	holdSearches(): () => void {
		const held = Promise.withResolvers<void>();
		this.#held = held.promise;
		return () => {
			this.#held = undefined;
			held.resolve();
		};
	}

	/** Puts `node` at `path`, making the folders above it. */
	set(path: string, node: FakeNode): void {
		const parts = path.split("/").filter(Boolean);
		for (let at = 1; at < parts.length; at++) {
			const above = `/${parts.slice(0, at).join("/")}`;
			if (!this.#nodes.has(above)) this.#nodes.set(above, { kind: "directory" });
		}
		this.#nodes.set(path, node);
	}

	readonly serve: StandIn["serve"] = (host, calls) => {
		const reach = this.#reach;
		const admit = () =>
			constant(this.#denied ? deny("files: no Read on the machine here", undefined) : allow({ access: reach.kind }));
		servedFolders(async (path) => this.#children(this.#resolved(path)), this.asked, failureOf).serve(host, calls);
		host.serve(
			FileShown,
			({ path }, _principal, _admitted, self) => {
				const asked = self.writable(0);
				return {
					entry: self.follow(asked, async () => ({ value: this.#shown(path), detach: () => {} })),
					refresh: async () => {
						asked.set(asked.value + 1);
						return null;
					},
				};
			},
			{ admit },
		);
		host.serve(
			Files,
			(params) =>
				recorded(calls, params, {
					home: constant({
						kind: "found" as const,
						home: this.home as FolderPath,
						scratch: `${this.home}/.scratch` as FolderPath,
					}),
					access: constant(this.#reach),
					refresh: async () => null,
					info: async ({ path }) => this.#entry(this.#reachable(path)),
					// A stand-in places a folder as its tree resolves it (links followed).
					folder: async ({ path }) => this.#resolved(path) as FolderPath,
					makeFolder: async ({ path }) => {
						this.#mayMake();
						const folder = path.length > 1 ? path.replace(/\/+$/, "") : path;
						if (!this.#nodes.has(folder)) this.set(folder, { kind: "directory" });
						return this.#resolved(folder) as FolderPath;
					},
					nearestFolder: async ({ path }) => {
						this.#mayMake();
						const missing: string[] = [];
						let step = path.length > 1 ? path.replace(/\/+$/, "") : path;
						for (; !this.#nodes.has(step); step = step.slice(0, step.lastIndexOf("/")) || "/")
							missing.unshift(step.slice(step.lastIndexOf("/") + 1));
						// The nearest entry there must be a folder, through its links: a file or a dangling link is refused.
						if (this.#nodes.get(this.#resolved(step))?.kind !== "directory")
							throw invalid("args", `files: not a folder: ${step}`, { message: messages.message("notFolder") });
						return { missing };
					},
					complete: async ({ folder, prefix }) => ({
						folder: this.#resolved(folder) as FolderPath,
						entries: this.#children(this.#resolved(folder))
							.filter((entry) => entry.name.startsWith(prefix))
							.map(({ name, kind }) => ({
								name,
								kind: kind === "directory" ? ("directory" as const) : ("file" as const),
							})),
						partial: false,
					}),
					read: async ({ path }) => {
						const node = this.#nodes.get(this.#resolved(path));
						if (node?.kind !== "file")
							throw invalid("args", `files: ${path} is no file`, { message: messages.message("notFile") });
						return { kind: "text" as const, text: node.text ?? "", size: (node.text ?? "").length };
					},
					search: async ({ folder, query }) => {
						await this.#held;
						return { files: this.#search(this.#resolved(folder), query), partial: false };
					},
					download: async () => ({ url: "/stand-in/download" }),
					page: async () => ({ url: "/stand-in/page" }),
					upload: async () => ({ url: "/stand-in/upload" }),
					attach: async () => ({ url: "/stand-in/attach", path: `${this.home}/upload` }),
					entry: async ({ folder, name }) => {
						const path = `${this.#resolved(folder)}/${name}`;
						return this.#nodes.has(path)
							? { kind: "present" as const, entry: this.#entry(path, false) }
							: { kind: "absent" as const };
					},
				}),
			{ admit },
		);
	};

	/** Refuses a folder's make, or the question before it, for a reader with Read alone, as `Files` does. */
	#mayMake(): void {
		if (this.#reach.kind === "read")
			throw forbidden("files: making a folder needs Use on the machine", {
				message: messages.message("makeNeedsUse"),
			});
	}

	/** The folders' reads, in order (`entries <path>`). */
	readonly asked: string[] = [];

	/** What `path` names now, as `FileShown` answers it. */
	#shown(path: string): ShownEntry {
		try {
			return { kind: "found", entry: this.#entry(this.#reachable(path)) };
		} catch (error) {
			return failureOf(error);
		}
	}

	/**
	 * `path` with its links followed, as the reach lets it be named: refused for Read where it leads outside the folders
	 * (`outsideFolders`), as `Files`' `reachablePath` judges the path the links lead to, never its spelling.
	 */
	#reachable(path: string): string {
		const resolved = this.#resolved(path);
		if (
			this.#reach.kind === "read" &&
			!this.#reach.folders.some((folder) => pathBelow(folder, resolved) !== undefined)
		)
			throw forbidden(`files: ${path} is outside the place's folders`, {
				message: messages.message("outsideFolders"),
			});
		return resolved;
	}

	/** `path` with its links followed (a trailing `/` dropped); refused where nothing is. */
	#resolved(path: string): string {
		let at = path.length > 1 ? path.replace(/\/+$/, "") : path;
		for (let hops = 0; hops < 40; hops++) {
			const node = this.#nodes.get(at);
			if (node === undefined) throw notFound(path);
			if (node.kind !== "symlink") return at;
			at = node.target;
		}
		throw failed(`too many links: ${path}`);
	}

	/** What `path` names: a link as itself unless `follow` (the default) reads its target's kind. */
	#entry(path: string, follow = true): FileEntry {
		const node = this.#nodes.get(path)!;
		const kind = node.kind === "symlink" && follow ? this.#nodes.get(this.#resolved(path))!.kind : node.kind;
		const name = path === "/" ? "/" : path.slice(path.lastIndexOf("/") + 1);
		const size = node.kind === "file" ? (node.text ?? "").length : 0;
		return { name, path, kind, size, modified: 0 as EpochMs };
	}

	/** Folder `folder`'s entries, links as themselves: folders first, then by name in byte order. */
	#children(folder: string): readonly FileEntry[] {
		const node = this.#nodes.get(folder);
		if (node?.kind !== "directory")
			throw invalid("args", `files: not a folder: ${folder}`, { message: messages.message("notFolder") });
		if (node.locked === true) throw failed(`permission denied: ${folder}`);
		const prefix = folder === "/" ? "/" : `${folder}/`;
		const entries = [...this.#nodes.keys()]
			.filter(
				(path) =>
					path.startsWith(prefix) && path.length > prefix.length && !path.slice(prefix.length).includes("/"),
			)
			.map((path) => this.#entry(path, false));
		return entries.sort(
			(a, b) =>
				Number(b.kind === "directory") - Number(a.kind === "directory") ||
				(a.name < b.name ? -1 : a.name > b.name ? 1 : 0),
		);
	}

	/**
	 * What a search below `folder` finds for `query`: every entry below it whose path relative to it ranks above 0 on
	 * the composer's scale (`rankLabel`), best first, then by path, each scored by its rank (the real search's walk, its
	 * bounds and dotted paths are `search.ts`' tests').
	 */
	#search(folder: string, query: string): FilesFound["files"] {
		const prefix = folder === "/" ? "/" : `${folder}/`;
		return [...this.#nodes.entries()]
			.filter(([path]) => path.startsWith(prefix) && path.length > prefix.length)
			.map(([path, node]) => {
				const relative = path.slice(prefix.length);
				return {
					path: relative,
					kind: node.kind === "directory" ? ("directory" as const) : ("file" as const),
					score: rankLabel(query, relative),
				};
			})
			.filter((found) => found.score > 0)
			.sort((a, b) => b.score - a.score || (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
	}

	/** Makes folder `path` readable, or unreadable (`locked`). */
	lock(path: string, locked: boolean): void {
		this.#nodes.set(path, { kind: "directory", locked });
	}
}
