// One observation of a declared config file: every source of both layers read (the device policy's file, its drop-ins
// by name, the OS store for `pi.json`; the Pi's file), then every chain walked again and every drop-in folder listed
// again: anything that moved makes the whole observation `unstable`, never half of two installs. A stable one is
// parsed by the file's format, checked (strict JSON, `$schema` dropped, the layer's schema, the base's own rules), and
// carries what the publisher compares (`sameObservation`) and what the watch plan needs.

import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import type { JsonValue } from "@earendil-works/chord/json";
import { equal } from "@earendil-works/pi-schema";
import type { ConfigLayer, ConfigProblem, ConfigSource } from "../api/v1/shared/config-layer.ts";
import type { ErasedConfigFile } from "./config-file.ts";
import { schemaErrors } from "./display.ts";
import { parseConfigText, parseProblemText } from "./formats.ts";
import { managedPolicy, registryPolicy, type StorePolicy } from "./os-policy.ts";
import type { ConfigPlaces, Owners } from "./places.ts";
import type { Ownership } from "./trust.ts";
import { type ConfigIo, codeOf, codeText, type Expected, readLeaf, unchanged, type Walked, walk } from "./walk.ts";

/** A source's outcome: a checked value, bytes that failed (its problems), or no bytes to check. */
export type SourceOutcome =
	| {
			readonly kind: "good";
			readonly hash: string;
			readonly value: JsonValue;
			/** No bytes, or whitespace only: `{}`, trusted only once it settled. */
			readonly empty: boolean;
			/** Keys the base dropped (`pi.json`'s Pi layer), for its reporter. */
			readonly dropped: readonly { readonly at: string; readonly text: string }[];
	  }
	| { readonly kind: "bad"; readonly hash: string; readonly problems: readonly SourceProblem[] }
	| { readonly kind: "unreadable"; readonly cause: "unreadable" | "ownership"; readonly text: string };

/** A problem of one source, before the publisher says what was done about it. */
export type SourceProblem = Omit<ConfigProblem, "layer" | "source" | "applied">;

/** One source as an observation saw it. */
export type SourceSeen = {
	readonly source: ConfigSource;
	/** What tells the source apart across observations: its path, or the store's key. */
	readonly key: string;
	/** Where its chain of links ends, when that is elsewhere. */
	readonly endsAt?: string;
	readonly outcome: SourceOutcome;
	/** The owners and modes of its chain's elements: a change of them is a change. */
	readonly ownership: readonly Ownership[];
};

/** A source read but not checked yet: its bytes (`json`: the OS store's text, plain JSON), or its unreadable outcome. */
type RawSource = Omit<SourceSeen, "outcome"> & {
	readonly raw:
		| { readonly kind: "bytes"; readonly bytes: Buffer; readonly json: boolean }
		| Extract<SourceOutcome, { kind: "unreadable" }>;
};

/** A layer as an observation saw it: where it looked, and the sources that exist there. */
export type LayerSeen = { readonly looked: readonly string[]; readonly sources: readonly SourceSeen[] };

/** What the watch plan needs of an observation: the walks it made and the folders it looked in. */
export type Looked = { readonly folders: readonly string[]; readonly walks: readonly Walked[] };

/** An observation: unstable (something moved meanwhile), or both layers as seen. */
export type Observation =
	| { readonly kind: "unstable"; readonly looked: Looked }
	| {
			readonly kind: "stable";
			readonly layers: { readonly admin: LayerSeen; readonly pi: LayerSeen };
			readonly looked: Looked;
	  };

/** One read: its walk, then what the walk found read and checked. */
type Visit = { readonly path: string; readonly expected: Expected; readonly rules: Owners; readonly walked: Walked };

/** Observes `file` at `places` through `io`. */
export async function observe(
	file: ErasedConfigFile,
	places: ConfigPlaces,
	io: ConfigIo,
	env: NodeJS.ProcessEnv,
): Promise<Observation> {
	const visits: Visit[] = [];
	const listings: Listing[] = [];
	const folders = lookedFolders(file.name, places);
	const visit = async (path: string, expected: Expected, rules: Owners): Promise<Walked> => {
		const walked = await walk(path, expected, rules, io);
		visits.push({ path, expected, rules, walked });
		return walked;
	};
	let unstable = false;
	const fileSource = async (path: string, rules: Owners): Promise<RawSource | undefined> => {
		const walked = await visit(path, "file", rules);
		const seen = await readWalked(path, walked, rules, io);
		if (seen === "unstable") unstable = true;
		return seen === "unstable" || seen === undefined ? undefined : seen;
	};
	const admin: RawSource[] = [];
	const adminLooked: string[] = [];
	if (places.admin.kind === "system") {
		const { folder, store, rules } = places.admin;
		if (folder !== undefined) {
			const main = join(folder, file.name);
			const dropIns = join(folder, `${stemOf(file.name)}.d`);
			adminLooked.push(main, `${dropIns}/`);
			const mainSeen = await fileSource(main, rules);
			if (mainSeen !== undefined) admin.push(mainSeen);
			const listing = await visit(dropIns, "listing", rules);
			if (listing.kind === "found") {
				const listed = await listingOf(listing.leaf.path, io);
				listings.push({ path: listing.leaf.path, listed });
				if (listed.kind === "failed") {
					// The folder's own failure, the same at the recheck: its entries are not known gone (`Publisher`).
					admin.push(unreadableSource(dropIns, codeText(listed.code), "unreadable", listing.elements));
				} else {
					for (const name of listed.names) {
						// Its logical path (the drop-in folder's, as written): the same source when the folder's link moves.
						const seen = await fileSource(join(dropIns, name), rules);
						if (seen !== undefined) admin.push(seen);
					}
				}
			} else if (listing.kind === "unreadable") {
				admin.push(
					unreadableSource(
						dropIns,
						listing.text,
						listing.ownership ? "ownership" : "unreadable",
						listing.elements,
					),
				);
			}
		}
		if (file.name === "pi.json" && store.kind !== "none") {
			const seen = await storeSource(store, rules, io, env, visit);
			if (seen === "unstable") unstable = true;
			else if (seen !== undefined) admin.push(seen);
			adminLooked.push(store.kind === "registry" ? store.key : store.plist);
		}
	}
	const piPath = join(places.configDir, file.name);
	const pi: RawSource[] = [];
	const piSeen = await fileSource(piPath, places.pi);
	if (piSeen !== undefined) pi.push(piSeen);
	const looked: Looked = { folders, walks: visits.map(({ walked }) => walked) };
	if (unstable || !(await stillThere(visits, listings, io))) return { kind: "unstable", looked };
	return {
		kind: "stable",
		layers: {
			admin: { looked: adminLooked, sources: await checked(file, "admin", admin, io) },
			pi: { looked: [piPath], sources: await checked(file, "pi", pi, io) },
		},
		looked,
	};
}

/**
 * The folders every observation of the file `name` looks in: the Pi's config folder, the admin's and its drop-ins', and
 * for `pi.json` the managed preferences' folder (its plist read on macOS).
 */
export function lookedFolders(name: string, places: ConfigPlaces): string[] {
	const folders = [places.configDir];
	const admin = places.admin;
	if (admin.kind !== "system") return folders;
	if (admin.folder !== undefined) folders.push(admin.folder, join(admin.folder, `${stemOf(name)}.d`));
	if (name === "pi.json" && admin.store.kind === "managed-preferences") folders.push(dirname(admin.store.plist));
	return folders;
}

/** Whether two stable observations saw the same: per source its key, outcome, bytes' hash, value and ownership. */
export function sameObservation(
	a: Extract<Observation, { kind: "stable" }>,
	b: Extract<Observation, { kind: "stable" }>,
): boolean {
	return sameLayer(a.layers.admin, b.layers.admin) && sameLayer(a.layers.pi, b.layers.pi);
}

/** The hash of a source's bytes (or an OS store's text): what tells two reads of it apart. */
function hashOf(bytes: Uint8Array | string): string {
	return createHash("sha256").update(bytes).digest("hex");
}

/** What a walk found at `path`, read: a source, none (missing), or `unstable`. */
async function readWalked(
	path: string,
	walked: Walked,
	rules: Owners,
	io: ConfigIo,
): Promise<RawSource | "unstable" | undefined> {
	if (walked.kind === "missing") return undefined;
	if (walked.kind === "unreadable") {
		return unreadableSource(path, walked.text, walked.ownership ? "ownership" : "unreadable", walked.elements);
	}
	const read = await readLeaf(walked.leaf, rules, io);
	if (read.kind === "unstable") return "unstable";
	const ownership = walked.elements.map(ownershipOf);
	if (read.kind === "unreadable") {
		return unreadableSource(path, read.text, read.ownership ? "ownership" : "unreadable", walked.elements);
	}
	return {
		source: { kind: "file", path },
		key: path,
		...(walked.leaf.path === path ? {} : { endsAt: walked.leaf.path }),
		raw: { kind: "bytes", bytes: read.bytes, json: false },
		ownership,
	};
}

/** An unreadable source at `path`. */
function unreadableSource(
	path: string,
	text: string,
	kind: "unreadable" | "ownership",
	elements: Walked["elements"],
): RawSource {
	return {
		source: { kind: "file", path },
		key: path,
		raw: { kind: "unreadable", cause: kind, text },
		ownership: elements.map(ownershipOf),
	};
}

function ownershipOf({ uid, gid, mode }: Ownership): Ownership {
	return { uid, gid, mode };
}

/** The stem of a file name (`pi` of `pi.json`): its drop-in folder is `<stem>.d`. */
function stemOf(name: string): string {
	return name.slice(0, -".json".length);
}

/** The OS store's `Policy` as a source: none when the store has none, `unstable` when its plist moved while read. */
async function storeSource(
	store: Exclude<Extract<ConfigPlaces["admin"], { kind: "system" }>["store"], { kind: "none" }>,
	rules: Owners,
	io: ConfigIo,
	env: NodeJS.ProcessEnv,
	visit: (path: string, expected: Expected, rules: Owners) => Promise<Walked>,
): Promise<RawSource | "unstable" | undefined> {
	let policy: StorePolicy;
	let source: ConfigSource;
	let ownership: Ownership[] = [];
	if (store.kind === "managed-preferences") {
		source = { kind: "managed-preferences", domain: store.domain, plist: store.plist, key: "Policy" };
		const walked = await visit(store.plist, "file", rules);
		if (walked.kind === "missing") return undefined;
		if (walked.kind === "unreadable") {
			return {
				...unreadableSource(
					store.plist,
					walked.text,
					walked.ownership ? "ownership" : "unreadable",
					walked.elements,
				),
				source,
			};
		}
		const read = await readLeaf(walked.leaf, rules, io);
		if (read.kind === "unstable") return "unstable";
		ownership = walked.elements.map(ownershipOf);
		if (read.kind === "unreadable") {
			return {
				...unreadableSource(store.plist, read.text, read.ownership ? "ownership" : "unreadable", walked.elements),
				source,
			};
		}
		policy = await managedPolicy(read.bytes, io);
	} else {
		source = { kind: "registry", key: store.key, value: "Policy" };
		policy = await registryPolicy(env.SystemRoot ?? "C:\\Windows", io);
	}
	if (policy.kind === "absent") return undefined;
	if (policy.kind === "unreadable") {
		return {
			source,
			key: keyOf(source),
			raw: { kind: "unreadable", cause: "unreadable", text: policy.text },
			ownership,
		};
	}
	return {
		source,
		key: keyOf(source),
		raw: { kind: "bytes", bytes: Buffer.from(policy.text, "utf8"), json: true },
		ownership,
	};
}

function keyOf(source: ConfigSource): string {
	return source.kind === "file" ? source.path : source.kind === "registry" ? source.key : source.plist;
}

/** A drop-in folder listed: its config names (`*.json`, no dot file, by name), or the failure's code. */
type Listed =
	| { readonly kind: "names"; readonly names: readonly string[] }
	| { readonly kind: "failed"; readonly code: string };

/** A drop-in folder's real path and what its listing gave. */
type Listing = { readonly path: string; readonly listed: Listed };

/** What listing the folder `path` gives (`Listed`). */
async function listingOf(path: string, io: ConfigIo): Promise<Listed> {
	try {
		const names = (await io.readdir(path)).filter((name) => name.endsWith(".json") && !name.startsWith("."));
		return { kind: "names", names: names.sort() };
	} catch (error) {
		return { kind: "failed", code: codeOf(error) };
	}
}

/**
 * Whether every walk finds the same chain again and every drop-in folder lists the same again: the same names, or the
 * same failure (a folder that can't be listed is stable, never a rewrite).
 */
async function stillThere(visits: readonly Visit[], listings: readonly Listing[], io: ConfigIo): Promise<boolean> {
	for (const { path, expected, rules, walked } of visits) {
		if (!(await unchanged(path, expected, walked, rules, io))) return false;
	}
	for (const { path, listed } of listings) {
		const now = await listingOf(path, io);
		if (listed.kind === "failed") {
			if (now.kind !== "failed" || now.code !== listed.code) return false;
			continue;
		}
		if (now.kind !== "names" || now.names.length !== listed.names.length) return false;
		if (now.names.some((name, i) => name !== listed.names[i])) return false;
	}
	return true;
}

/** The sources of `layer`, their bytes parsed and checked as `file` says. */
async function checked(
	file: ErasedConfigFile,
	layer: ConfigLayer,
	sources: readonly RawSource[],
	io: ConfigIo,
): Promise<SourceSeen[]> {
	const out: SourceSeen[] = [];
	for (const { raw, ...seen } of sources) {
		const outcome =
			raw.kind === "bytes" ? await checkedBytes(file, layer, seen.source, raw.bytes, raw.json, io) : raw;
		out.push({ ...seen, outcome });
	}
	return out;
}

/** A source's bytes parsed (`json`: the OS store's text, plain JSON), `$schema` dropped, checked by schema and the base's rules. */
async function checkedBytes(
	file: ErasedConfigFile,
	layer: ConfigLayer,
	source: ConfigSource,
	bytes: Buffer,
	json: boolean,
	io: ConfigIo,
): Promise<SourceOutcome> {
	const hash = hashOf(bytes);
	const parsed = parseConfigText(json ? "json" : file.format, bytes);
	if (!parsed.ok) {
		const where = parsed.line === undefined ? {} : { line: parsed.line, column: parsed.column! };
		return { kind: "bad", hash, problems: [{ kind: "syntax", ...where, text: parseProblemText(parsed) }] };
	}
	let value = parsed.value;
	if (value !== null && typeof value === "object" && !Array.isArray(value) && Object.hasOwn(value, "$schema")) {
		const { $schema: _schema, ...rest } = value;
		value = rest;
	}
	const schema = layer === "admin" ? file.adminSchema : file.schema;
	const errors = schemaErrors(schema, value);
	if (errors.length > 0) {
		const problems = errors.map(({ at, text }) => {
			const hint = layer === "admin" && text === "unknown key" ? file.hints?.[at] : undefined;
			return { kind: "schema" as const, at, text: hint === undefined ? text : `${text}: ${hint}` };
		});
		return { kind: "bad", hash, problems };
	}
	if (file.refine === undefined) return { kind: "good", hash, value, empty: parsed.empty, dropped: [] };
	const refined = await file.refine(layer, value, source, (path) => io.realpath(path));
	if (!refined.ok) {
		return { kind: "bad", hash, problems: refined.problems.map(({ at, text }) => ({ kind: "schema", at, text })) };
	}
	return { kind: "good", hash, value: refined.value, empty: parsed.empty, dropped: refined.dropped };
}

function sameLayer(a: LayerSeen, b: LayerSeen): boolean {
	return a.sources.length === b.sources.length && a.sources.every((source, i) => sameSource(source, b.sources[i]!));
}

function sameSource(a: SourceSeen, b: SourceSeen): boolean {
	if (a.key !== b.key || a.ownership.length !== b.ownership.length) return false;
	if (
		!a.ownership.every(
			(o, i) => o.uid === b.ownership[i]!.uid && o.gid === b.ownership[i]!.gid && o.mode === b.ownership[i]!.mode,
		)
	) {
		return false;
	}
	const x = a.outcome;
	const y = b.outcome;
	switch (x.kind) {
		case "good":
			return y.kind === "good" && x.hash === y.hash && equal(x.value, y.value);
		case "bad":
			return y.kind === "bad" && x.hash === y.hash;
		case "unreadable":
			return y.kind === "unreadable" && x.text === y.text;
	}
}
