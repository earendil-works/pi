// Files (`@earendil-works/p4/v1/files`) on a page stand-in's server, for the files plugin's page tests on stand-ins:
// one machine's files as an in-memory tree the test seeds and changes (`set`, `lock`), answering `home` (followed),
// `info` (through links), `complete` and `read` as the real `Files` does, a folder's `FolderListing` (folders first,
// then by name, `FILES_PAGE` at first, More widening it, `refresh` reading it again; through
// `folder-stand-in.ts`) and a shown path's `FileShown`, and refusing what the tree marks unreadable with the machine's
// words (a listing's or a shown path's failure as its value, as the real ones answer it). The person is admitted unless `denied` (no Use on the machine there), as the machine rule says.
// What it answers is seeded: the machine's real reading (links, permissions, encodings) is `Files`' own tests'.

import { allow, constant, deny, type EpochMs, type FolderPath, invalid } from "@earendil-works/p4/v1";
import { type FileEntry, FileShown, Files, type ShownEntry } from "@earendil-works/p4/v1/files";
import type { StandIn } from "@earendil-works/p4/v1/testing/page";
import { servedFolders } from "./folder-stand-in.ts";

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

	/** A tree with `home` (a folder) and `nodes` by full path; the root and the folders above each path are made. */
	constructor(home: string, nodes: Readonly<Record<string, FakeNode>>, options: { readonly denied?: boolean } = {}) {
		this.home = home;
		this.#denied = options.denied ?? false;
		this.#nodes.set("/", { kind: "directory" });
		this.set(home, { kind: "directory" });
		for (const [path, node] of Object.entries(nodes)) this.set(path, node);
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
		const admit = () => constant(this.#denied ? deny("files: no Use on the machine here", undefined) : allow({}));
		servedFolders(async (path) => this.#children(this.#resolved(path)), this.asked).serve(host, calls);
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
			() => ({
				home: constant({ kind: "found" as const, home: this.home as FolderPath }),
				refresh: async () => null,
				info: async ({ path }) => this.#entry(this.#resolved(path)),
				complete: async ({ folder, prefix }) => ({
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
					if (node?.kind !== "file") throw invalid("args", `files: ${path} is no file`);
					return { kind: "text" as const, text: node.text ?? "", size: (node.text ?? "").length };
				},
				search: async () => ({ files: [], partial: false }),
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

	/** The folders' reads, in order (`entries <path>`). */
	readonly asked: string[] = [];

	/** What `path` names now, as `FileShown` answers it. */
	#shown(path: string): ShownEntry {
		try {
			return { kind: "found", entry: this.#entry(this.#resolved(path)) };
		} catch (error) {
			return { kind: "failed", details: error instanceof Error ? error.message : String(error) };
		}
	}

	/** `path` with its links followed (a trailing `/` dropped); refused where nothing is. */
	#resolved(path: string): string {
		let at = path.length > 1 ? path.replace(/\/+$/, "") : path;
		for (let hops = 0; hops < 40; hops++) {
			const node = this.#nodes.get(at);
			if (node === undefined) throw invalid("args", `files: no such file or folder: ${path}`);
			if (node.kind !== "symlink") return at;
			at = node.target;
		}
		throw invalid("args", `files: too many links: ${path}`);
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
		if (node?.kind !== "directory") throw invalid("args", `files: not a folder: ${folder}`);
		if (node.locked === true) throw invalid("args", `files: permission denied: ${folder}`);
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

	/** Makes folder `path` readable, or unreadable (`locked`). */
	lock(path: string, locked: boolean): void {
		this.#nodes.set(path, { kind: "directory", locked });
	}
}
