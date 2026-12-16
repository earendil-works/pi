// What the reader watches for each declaration (target §28, "Watching"), on a Chord file watcher of its own: the
// folders it looked in (the Pi's config folder, the device policy's folder, each drop-in folder), each folder holding a
// link of a chain, each real leaf's own folder, and every file and link it read, as the folders list them. Never an
// immutable store entry's folder (`/nix/store`: sticky and root's, the entry root's with no write bit; nothing but
// root replaces it, and a change arrives as a re-point of a link in a watched folder). A folder newly needed is held
// and its listing awaited before the next observation (arm, then read). A change asks the declarations whose plan
// holds the changed path's folder (or the path itself, a folder made or removed) to observe.

import { dirname, isAbsolute, relative } from "node:path";
import type { Context } from "@earendil-works/chord/context";
import type { FileWatcher } from "@earendil-works/chord/files";
import type { Looked } from "./observation.ts";
import type { Element, Walked } from "./walk.ts";

/** What one declaration's watch holds: folders watched, files and links wanted. */
type Needs = { readonly folders: ReadonlySet<string>; readonly wants: ReadonlySet<string> };

const NOTHING: Needs = { folders: new Set(), wants: new Set() };

/** The watches of every declaration, by its owner (a publisher). */
export class WatchPlan<O> {
	readonly #files: FileWatcher;
	readonly #held = new Map<O, Needs>();
	readonly #byFolder = new Map<string, Set<O>>();

	constructor(files: FileWatcher) {
		this.#files = files;
	}

	/**
	 * Moves `owner`'s watches to what `looked` needs; resolves once each newly watched folder was listed, with whether
	 * there was one (then the owner observes again: what changed before the watch counts).
	 */
	async update(owner: O, looked: Looked, context: Context): Promise<boolean> {
		const needs = needsOf(looked);
		const before = this.#held.get(owner) ?? NOTHING;
		const added: string[] = [];
		for (const folder of needs.folders) {
			if (before.folders.has(folder)) continue;
			this.#files.watchDirectory(folder);
			this.#index(folder).add(owner);
			added.push(folder);
		}
		for (const want of needs.wants) if (!before.wants.has(want)) this.#files.want(want);
		this.#drop(owner, before, needs);
		this.#held.set(owner, needs);
		for (const folder of added) await this.#files.listed(folder, context);
		return added.length > 0;
	}

	/** Lets go of everything `owner` watches. */
	release(owner: O): void {
		const before = this.#held.get(owner);
		if (before === undefined) return;
		this.#drop(owner, before, NOTHING);
		this.#held.delete(owner);
	}

	/** The owners whose plan holds `path`'s folder, or `path` itself as a folder. */
	ownersOf(path: string): ReadonlySet<O> {
		const owners = new Set<O>();
		for (const folder of [path, dirname(path)])
			for (const owner of this.#byFolder.get(folder) ?? []) owners.add(owner);
		return owners;
	}

	#index(folder: string): Set<O> {
		let owners = this.#byFolder.get(folder);
		if (owners === undefined) {
			owners = new Set();
			this.#byFolder.set(folder, owners);
		}
		return owners;
	}

	/** Releases what `before` holds and `after` doesn't. */
	#drop(owner: O, before: Needs, after: Needs): void {
		for (const folder of before.folders) {
			if (after.folders.has(folder)) continue;
			this.#files.unwatchDirectory(folder);
			const owners = this.#byFolder.get(folder);
			owners?.delete(owner);
			if (owners?.size === 0) this.#byFolder.delete(folder);
		}
		for (const want of before.wants) if (!after.wants.has(want)) this.#files.release(want);
	}
}

/** The folders and files one observation needs watched. */
function needsOf(looked: Looked): Needs {
	const folders = new Set(looked.folders);
	const wants = new Set<string>();
	for (const walked of looked.walks) {
		for (const element of walked.elements) {
			if (element.role !== "link") continue;
			folders.add(dirname(element.path));
			wants.add(element.path);
		}
		const end = walked.kind === "found" ? walked.leaf.path : walked.at;
		if (immutable(walked, end)) continue;
		folders.add(dirname(end));
		if (walked.kind === "found" && walked.leaf.role === "file") wants.add(end);
		// A drop-in folder is watched itself where it really is (behind a link too, and with no entry yet): an entry
		// added there is a change.
		if (walked.kind === "found" && walked.leaf.role === "listing") folders.add(end);
	}
	return { folders, wants };
}

/**
 * Whether the folder of `end` lies in an immutable store entry: a folder on the way that is sticky and root's holds an
 * element (the end itself, or a folder the end lies in) that is root's with no write bit for anyone.
 */
function immutable(walked: Walked, end: string): boolean {
	const elements = walked.elements;
	const byPath = new Map<string, Element>(elements.map((element) => [element.path, element]));
	for (const element of elements) {
		if (element.role === "link" || element.uid !== 0 || (element.mode & 0o222) !== 0) continue;
		const holder = byPath.get(dirname(element.path));
		if (holder === undefined || holder.uid !== 0 || (holder.mode & 0o1000) === 0) continue;
		const below = relative(element.path, end);
		if (below === "" || !(below.startsWith("..") || isAbsolute(below))) return true;
	}
	return false;
}
