// What this checkout's contracts break for plugins built against a release's (`contractBreaks`): a released version
// changed in place, one nobody serves any more, a registry's entries or a component's props that no longer fit. Each
// with the key an exception to it is listed under (`test/released-contracts.test.ts`) and what its author does instead.

import type { ObjectContract, PluginContracts } from "./contracts.ts";
import { schemaText, versionChanges } from "./schema-text.ts";
import { type Side, shapeBreaks, type Typed } from "./shape-breaks.ts";
import type { Shape } from "./type-shapes.ts";

/**
 * One break: its key, the contract it is of (an export's name for a schema or a function) and where that is exported, the
 * contracts it reaches plugins through, and what to do. `hits`: whom, the plugins built with the
 * release as soon as the new one runs (`installed`), those that have it in a table, once they are built with the new one
 * (`stored`), or their authors then, as their type check says (`raised`); a plugin keeps its own copy until then. `unsure`:
 * what serves the contract wasn't found, so it may be none.
 */
export type ContractBreak = {
	readonly key: string;
	readonly name: string;
	readonly at: string;
	readonly through: readonly string[];
	readonly instead: string;
	readonly hits: "installed" | "stored" | "raised" | "unsure";
	/** What was and what is, where the key doesn't say it. */
	readonly changes?: readonly string[];
};

/** What facets serve, whether a contract file exports it or not, by host: per object each version with its fingerprint. */
type Served = Readonly<
	Record<string, { readonly objects: Readonly<Record<string, Readonly<Record<number, string>>>> }>
>;

/** What its author does about each kind of break. */
const INSTEAD: Readonly<
	Record<
		| "inPlace"
		| "unserved"
		| "gone"
		| "unexported"
		| "unfound"
		| "entry"
		| "context"
		| "props"
		| "implemented"
		| "schema"
		| "value",
		string
	>
> = {
	inPlace:
		"put the released version back as it was and make the change its next one: `evolve(V1, (e) => e.…)`, its server naming the old one in `accepts` (`accepts: { 1: {} }` also where a member was only added)",
	unserved:
		"name the version in `accepts` where its server serves it (`host.serve`, `thingServer`), with what changed",
	gone: "go on serving it: the plugins built on that release bring its declaration (one no contract file exports any more is fine; its author's next version reads the changelog)",
	unexported: "export it again, or say in CHANGELOG.md what to write instead, before and after",
	unfound: "serve it where its plugin's server is (`host.serve`), as it was: whoever reads it waits for it",
	entry: "keep the old shape beside the new one (an optional member more breaks nobody), or declare the registry with its next `version` and map the old one both ways in its `host.serve`, `accepts: { 1: { contribution, value } }`",
	context:
		"keep what its readers get and add to it only what may be missing, or give the new value a context of its own beside it: hooks of older plugins read this one",
	props: "keep the old props working and make a new one optional: a component has no versions",
	implemented:
		"put it back at the version it was: nothing maps an older kind that implements it. What is new goes into an interface of its own beside it",
	schema:
		"put it back as it was and give the new shape a name of its own: another plugin may have it in a table, which then doesn't open",
	value: "keep it beside the new one under another name, or say in CHANGELOG.md what to write instead, before and after",
};

/**
 * See the file's head; each break once, whatever it reaches plugins through. An object no contract file exports any more
 * is none while `now` serves the versions the release served.
 */
export function contractBreaks(
	released: PluginContracts,
	now: PluginContracts & { readonly serves?: Served },
): readonly ContractBreak[] {
	const found = new Map<string, ContractBreak & { readonly through: string[] }>();
	let of: Pick<ContractBreak, "name" | "at"> = { name: "", at: "" };
	const add = (
		key: string,
		through: string,
		instead: string,
		hits: ContractBreak["hits"] = "installed",
		changes?: readonly string[],
	) => {
		const known = found.get(key);
		const more = changes === undefined || changes.length === 0 ? {} : { changes };
		if (known === undefined) found.set(key, { key, ...of, through: [through], instead, hits, ...more });
		else if (!known.through.includes(through)) known.through.push(through);
	};
	for (const [name, was] of Object.entries(released.contracts)) {
		const is = now.contracts[name];
		of = { name, at: is?.at ?? was.at };
		if (is === undefined && was.kind === "object" && servesStill(name, was, now.serves)) continue;
		if (is === undefined || is.kind !== was.kind) {
			// Nobody asks the running plugin for these: whoever has one keeps it.
			if (was.kind === "schema" || was.kind === "value") add(`${name}: gone`, was.at, INSTEAD.value, "raised");
			else if (is === undefined && was.kind === "object" && now.unexported?.objects[name] !== undefined)
				for (const { key, instead, hits } of unexportedBreaks(name, was, now.unexported.objects[name]))
					add(key, was.at, instead, hits);
			else {
				// A registry and a token served from elsewhere have no name to tell them by; a context's provider isn't looked for.
				const isUnsure =
					(was.kind === "registry" && now.unexported?.registries) ||
					(was.kind === "component" && now.unexported?.components) ||
					(was.kind === "context" && now.unexported !== undefined);
				add(`${name}: gone`, was.at, INSTEAD.gone, is === undefined && isUnsure ? "unsure" : "installed");
			}
			continue;
		}
		const shapes = (side: Side, before: Shape, after: Shape, instead: string) => {
			const typed = (shape: Shape, { types }: PluginContracts): Typed => ({ shape, types });
			for (const text of shapeBreaks(typed(before, released), typed(after, now), side, name))
				add(`${text} (a plugin ${side} it)`, `${name}, ${is.at}`, instead);
		};
		if (was.kind === "object" && is.kind === "object")
			for (const { key, instead, hits, changes } of versionBreaks(name, was, is))
				add(key, is.at, instead, hits, changes);
		if (was.kind === "registry" && is.kind === "registry") {
			if (was.version === is.version) {
				shapes("gives", was.entry, is.entry, INSTEAD.entry);
				shapes("gets", was.value, is.value, INSTEAD.entry);
			}
			if (is.unseen && !was.unseen) add(`${name}: nothing found that serves it`, is.at, INSTEAD.unfound, "unsure");
			// Who read a version and who added to it, each as the release served them.
			const [readers, adders] = [new Set([...was.accepts, was.version]), new Set(was.adds ?? was.accepts)];
			if (was.entry !== "never") adders.add(was.version);
			const hits = is.unseen ? "unsure" : "installed";
			for (const version of new Set([...readers, ...adders])) {
				// Said of all its versions at once, just above.
				if (version === is.version || (is.unseen && !was.unseen)) continue;
				if (readers.has(version) && !is.accepts.includes(version))
					add(`${name} v${version}: no longer served`, is.at, INSTEAD.entry, hits);
				else if (adders.has(version) && !(is.adds ?? is.accepts).includes(version))
					add(`${name} v${version}: what plugins add to it is left out now`, is.at, INSTEAD.entry, hits);
			}
		}
		if (was.kind === "component" && is.kind === "component") {
			shapes("gives", was.props, is.props, INSTEAD.props);
			shapes("gets", was.props, is.props, INSTEAD.props);
		}
		if (was.kind === "context" && is.kind === "context") {
			shapes("gives", was.value, is.value, INSTEAD.context);
			shapes("gets", was.value, is.value, INSTEAD.context);
		}
		if (was.kind === "schema" && is.kind === "schema" && was.fingerprint !== is.fingerprint) {
			const changes = [`it was ${schemaText(was.schema)}, is ${schemaText(is.schema)}`];
			add(`${name}: another schema`, is.at, INSTEAD.schema, "stored", changes);
		}
		if (was.kind === "value" && is.kind === "value") {
			const typed = (shape: Shape, { types }: PluginContracts): Typed => ({ shape, types });
			for (const text of shapeBreaks(typed(was.type, released), typed(is.type, now), "gets", name))
				add(text, is.at, INSTEAD.value, "raised");
		}
	}
	return [...found.values()];
}

/** Whether `serves` has every version of object contract `name` that the release served, as the release had it. */
function servesStill(name: string, was: ObjectContract, serves: Served | undefined): boolean {
	const hosts = Object.values(serves ?? {});
	return (
		was.served.length > 0 &&
		was.served.every((version) => hosts.some(({ objects }) => objects[name]?.[version] === was.versions[version]))
	);
}

/** What is left of object contract `name`, which no contract file exports any more, served at versions `served`. */
function unexportedBreaks(
	name: string,
	was: ObjectContract,
	served: readonly number[] | "unread",
): readonly VersionBreak[] {
	const then = was.served.length > 0 ? was.served : Object.keys(was.versions).map(Number);
	const isServed = (version: number) => served !== "unread" && served.includes(version);
	const left = then.filter((version) => !isServed(version));
	if (left.length === 0)
		return [{ key: `${name}: served, and exported no more`, instead: INSTEAD.unexported, hits: "raised" }];
	const hits = served === "unread" ? "unsure" : "installed";
	return left.map((version) => ({
		key: `${name} v${version}: no longer served`,
		instead: INSTEAD.unserved,
		hits,
	}));
}

/** A break of one version, its contract known. */
type VersionBreak = Omit<ContractBreak, "name" | "at" | "through">;

/** The released versions of object contract `name` that changed in place, or that are served no more. */
function versionBreaks(name: string, was: ObjectContract, is: ObjectContract): readonly VersionBreak[] {
	// One nothing in Pi Roam serves (an interface: kinds do) has every version it declared.
	const versions = was.served.length > 0 ? was.served : Object.keys(was.versions).map(Number);
	const newest = ({ versions: all }: ObjectContract) => Math.max(...Object.keys(all).map(Number));
	const breaks: VersionBreak[] = [];
	if (is.implemented && newest(is) > newest(was))
		breaks.push({
			key: `${name} v${newest(was)}: an interface at a newer version`,
			instead: INSTEAD.implemented,
			hits: "installed",
		});
	for (const version of versions) {
		const now = is.versions[version];
		if (now !== undefined && now !== was.versions[version]) {
			const [before, after] = [was.made?.[version], is.made?.[version]];
			const changes = before === undefined || after === undefined ? [] : versionChanges(before, after);
			// Without a fingerprint (a schema that can't be read there) only what is read of both can differ.
			if (changes.length === 0 && (now === "" || was.versions[version] === "")) continue;
			breaks.push({
				key: `${name} v${version}: changed in place`,
				instead: INSTEAD.inPlace,
				hits: "installed",
				...(changes.length === 0 ? {} : { changes }),
			});
			continue;
		}
		const there = was.served.length > 0 ? is.served.includes(version) : now !== undefined;
		// Read of a plugin's source, nothing found that serves it says little.
		const hits = is.made !== undefined && is.served.length === 0 ? "unsure" : "installed";
		if (!there) breaks.push({ key: `${name} v${version}: no longer served`, instead: INSTEAD.unserved, hits });
	}
	return breaks;
}
