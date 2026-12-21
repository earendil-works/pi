// The package-lock.json of a local release's install (release-local.ts): Pi Roam's production dependencies as the
// repository's package-lock.json resolves them, each third-party package at the version that lock gives it, Pi Roam and
// the workspace packages from their tarballs. `npm ci` installs exactly that, so a release ships the dependencies the
// repository's lock holds, which are reviewed with each change, not what the registry serves on the day of the build
// (ERNDL-1089: 33 of the app's third-party packages were at versions the lock did not hold), and two builds of one
// commit install the same tree.
//
// The versions are the repository's; the places are an install's of Pi Roam alone, hoisted as npm hoists: every package
// in the install's own `node_modules/`, so a plugin outside Pi Roam finds the page's packages there, unless its name
// comes at two versions. Then the one at the top of the repository's tree stays at the top, and each other one is
// nested where the repository nests it, under the place of the package whose folder holds it. Every dependency is then
// found again in the install's tree, as Node finds it, and must be the package the repository's tree finds: a tree that
// would resolve one otherwise fails, naming it.

/** A package-lock.json of version 2 or 3: its package entries by their place in the tree. */
export type Lock = {
	readonly lockfileVersion: number;
	readonly packages: Readonly<Record<string, LockEntry>>;
};

/** A package entry of a lock: the fields read here; the others are copied as npm wrote them. */
export type LockEntry = {
	readonly name?: string;
	readonly version?: string;
	readonly link?: boolean;
	readonly resolved?: string;
	readonly dependencies?: Readonly<Record<string, string>>;
	readonly optionalDependencies?: Readonly<Record<string, string>>;
	readonly peerDependencies?: Readonly<Record<string, string>>;
	readonly peerDependenciesMeta?: Readonly<Record<string, { readonly optional?: boolean }>>;
	readonly [field: string]: unknown;
};

/** A packed workspace package as the install takes it: its `file:` spec, and the tarball's integrity. */
export type Tarball = { readonly spec: string; readonly integrity: string };

/** One dependency in the repository's tree: the place of the package needing it, its name, and where it was found. */
type Need = { readonly from: string; readonly name: string; readonly found: string };

/**
 * The install's lock: its root depends on Pi Roam's tarball, and holds Pi Roam, the workspace package in the
 * repository's folder `roamPlace` (`apps/roam`), and every package Pi Roam needs at run time (dependencies, optional
 * ones and required peers, through each other) at its version in `lock`, the workspace packages from `tarballs`, by
 * name.
 */
export function releaseLock(lock: Lock, roamPlace: string, tarballs: ReadonlyMap<string, Tarball>): Lock {
	if (lock.lockfileVersion < 2) throw new Error(`release-lock: a lock of version ${lock.lockfileVersion}, not 2 or 3`);
	const workspaces = workspacesOf(lock);
	const piRoamName = workspaces.get(roamPlace);
	if (piRoamName === undefined) throw new Error(`release-lock: ${roamPlace} is no workspace package of the lock`);
	const needs = runtimeNeeds(lock, roamPlace);
	const placed = new Set(needs.map(({ found }) => found));
	const versions = versionsByName(lock, placed);
	// A package's place in the install, by its place in the repository's tree.
	const placeOf = (place: string): string => {
		if (place === roamPlace) return `node_modules/${piRoamName}`;
		const entry = lock.packages[place]!;
		if (entry.link === true) return `node_modules/${workspaces.get(entry.resolved!)}`;
		const name = nameAt(place);
		if (versions.get(name)!.size === 1 || place === `node_modules/${name}`) return `node_modules/${name}`;
		const holder = place.slice(0, place.lastIndexOf("/node_modules/"));
		const holderPlace = workspaces.has(holder) ? `node_modules/${workspaces.get(holder)}` : placeOf(holder);
		return `${holderPlace}/node_modules/${name}`;
	};
	const tarballOf = (name: string): Tarball => {
		const tarball = tarballs.get(name);
		if (tarball === undefined) throw new Error(`release-lock: the workspace package ${name} has no tarball`);
		return tarball;
	};
	const packages: Record<string, LockEntry> = {
		"": { dependencies: { [piRoamName]: tarballOf(piRoamName).spec } },
		[placeOf(roamPlace)]: workspaceEntry(lock.packages[roamPlace]!, tarballOf(piRoamName)),
	};
	for (const place of placed) {
		const at = placeOf(place);
		if (Object.hasOwn(packages, at)) throw new Error(`release-lock: two packages of the lock go to ${at}`);
		const entry = lock.packages[place]!;
		packages[at] =
			entry.link === true
				? workspaceEntry(lock.packages[entry.resolved!]!, tarballOf(workspaces.get(entry.resolved!)!))
				: entry;
	}
	for (const { from, name, found } of needs) {
		if (resolveFrom(packages, placeOf(from), name) !== placeOf(found)) {
			throw new Error(`release-lock: in the install, ${placeOf(from)} would not find ${name} at ${placeOf(found)}`);
		}
	}
	const sorted = Object.entries(packages).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
	return { lockfileVersion: 3, packages: Object.fromEntries(sorted) };
}

/** The workspace packages of `lock`: each one's folder in the repository and its name. */
function workspacesOf(lock: Lock): Map<string, string> {
	const found = new Map<string, string>();
	for (const [place, entry] of Object.entries(lock.packages)) {
		if (place === "" || place.split("/").includes("node_modules") || entry.name === undefined) continue;
		found.set(place, entry.name);
	}
	return found;
}

/**
 * Every dependency the workspace package at `start` needs at run time, through each other: each dependency, optional
 * one and required peer, found as Node finds it, from the needing package's folder up through each `node_modules/`. A
 * link (a workspace package) is followed to its folder. A required dependency the lock does not hold fails: the lock is
 * not the repository's install.
 */
function runtimeNeeds(lock: Lock, start: string): Need[] {
	const needs: Need[] = [];
	const seen = new Set<string>([start]);
	const queue = [start];
	for (let place = queue.shift(); place !== undefined; place = queue.shift()) {
		const linked = lock.packages[place]!;
		const folder = linked.link === true ? linked.resolved! : place;
		const entry = lock.packages[folder]!;
		const optional = entry.optionalDependencies ?? {};
		const required = Object.keys(entry.peerDependencies ?? {}).filter(
			(name) => entry.peerDependenciesMeta?.[name]?.optional !== true,
		);
		for (const name of [...Object.keys(entry.dependencies ?? {}), ...Object.keys(optional), ...required]) {
			const found = resolveFrom(lock.packages, folder, name);
			if (found === undefined) {
				if (Object.hasOwn(optional, name)) continue;
				throw new Error(`release-lock: ${folder} needs ${name}, which the lock does not hold`);
			}
			needs.push({ from: place, name, found });
			if (seen.has(found)) continue;
			seen.add(found);
			queue.push(found);
		}
	}
	return needs;
}

/** The place of the package `name` as Node finds it from the folder `from`: `<folder>/node_modules/<name>`, up. */
function resolveFrom(packages: Readonly<Record<string, unknown>>, from: string, name: string): string | undefined {
	for (let folder = from; ; folder = folder.slice(0, Math.max(folder.lastIndexOf("/node_modules/"), 0))) {
		const place = folder === "" ? `node_modules/${name}` : `${folder}/node_modules/${name}`;
		if (Object.hasOwn(packages, place)) return place;
		if (folder === "") return undefined;
	}
}

/** The package name of a place in a tree: what follows its last `node_modules/`. */
function nameAt(place: string): string {
	return place.slice(place.lastIndexOf("node_modules/") + "node_modules/".length);
}

/** The versions of each package name among the places `placed` (a workspace package has one: its own). */
function versionsByName(lock: Lock, placed: ReadonlySet<string>): Map<string, Set<string>> {
	const versions = new Map<string, Set<string>>();
	for (const place of placed) {
		const entry = lock.packages[place]!;
		const version = entry.link === true ? `link:${entry.resolved}` : String(entry.version);
		const name = nameAt(place);
		versions.set(name, (versions.get(name) ?? new Set()).add(version));
	}
	return versions;
}

/** A workspace package's entry in the install: the repository's entry with its tarball, without its name. */
function workspaceEntry(entry: LockEntry, tarball: Tarball): LockEntry {
	const { name: _name, ...fields } = entry;
	return { ...fields, resolved: tarball.spec, integrity: tarball.integrity };
}
