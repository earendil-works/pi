// Files (`@earendil-works/p4/v1/files`) on a page stand-in's server, for the files plugin's page tests on stand-ins:
// one machine's files as an in-memory tree the test seeds and changes (`set`, `remove`), answering `home`, `info`
// (through links), `entries` (folders first, then by name in byte order, `FILES_PAGE` a page, `next` where more
// follow), `complete` and `read` as the real `Files` does, and refusing what the tree marks unreadable with the
// machine's words. The person is admitted unless `denied` (no Use on the machine there), as the machine rule says.
// What it answers is seeded: the machine's real reading (links, permissions, encodings) is `Files`' own tests'.

import { allow, constant, deny, type EpochMs, type FolderPath, invalid } from "@earendil-works/p4/v1";
import { FILES_PAGE, type FileEntry, Files, type FilesPage } from "@earendil-works/p4/v1/files";
import type { StandIn } from "@earendil-works/p4/v1/testing/page";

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

	/** A tree with `home` (a folder) and `nodes` by full path; the folders above each path are made. */
	constructor(home: string, nodes: Readonly<Record<string, FakeNode>>, options: { readonly denied?: boolean } = {}) {
		this.home = home;
		this.#denied = options.denied ?? false;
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

	readonly serve: StandIn["serve"] = (host) => {
		host.serve(
			Files,
			() => ({
				home: async () => this.home as FolderPath,
				info: async ({ path }) => this.#entry(this.#resolved(path)),
				entries: async ({ path, after }) => this.#entries(this.#resolved(path), after),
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
			{
				admit: () => constant(this.#denied ? deny("files: no Use on the machine here", undefined) : allow({})),
			},
		);
	};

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

	/** A page of folder `folder`'s entries after `after`. */
	#entries(folder: string, after: FilesPage["next"]): FilesPage {
		const all = this.#children(folder);
		const from =
			after === undefined
				? 0
				: all.findIndex(
						(entry) =>
							Number(entry.kind === "directory") < Number(after.folder) ||
							(Number(entry.kind === "directory") === Number(after.folder) && entry.name > after.name),
					);
		const start = from === -1 ? all.length : from;
		const entries = all.slice(start, start + FILES_PAGE);
		const last = entries.at(-1);
		return start + FILES_PAGE < all.length && last !== undefined
			? { entries, next: { folder: last.kind === "directory", name: last.name } }
			: { entries };
	}

	/** Makes folder `path` readable, or unreadable (`locked`). */
	lock(path: string, locked: boolean): void {
		this.#nodes.set(path, { kind: "directory", locked });
	}
}
