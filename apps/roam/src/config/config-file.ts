// A plugin's own config file (`/v1/server`, target §28): declared in its facet (`defineConfigFile`, contributed to
// `ConfigFiles`), followed by its objects (`configFile`): the file's state per layer with a generation, the fence a
// committing transaction checks (`current`), and the owner's per-entry outcomes (`report`). The reader (`ServerRuntime`'s
// `config`, `config-reader.ts`) finds, checks, parses and watches the files; one declaration holds a name.

import {
	type ComposeContext,
	defineRegistry,
	type FollowAttach,
	invalid,
	type RegistryTable,
	type RegistryValue,
	type Schema,
	type Self,
	type Static,
} from "@earendil-works/chord";
import type { Context } from "@earendil-works/chord/context";
import type { JsonValue } from "@earendil-works/chord/json";
import { ServerRuntime } from "../api/v1/server.ts";
import type { ConfigGeneration, ConfigLayer, ConfigProblem, ConfigSource } from "../api/v1/shared/config-layer.ts";

export type { ConfigGeneration };

import type { ConfigFileReport } from "../api/v1/shared/config-report.ts";
import type { PluginPath } from "../api/v1/shared/ids.ts";
import type { PiRoamPrincipal } from "../app.ts";
import { type ConfigDisplay, checkDisplay, type ShownValue } from "./display.ts";
import type { ConfigFormat } from "./formats.ts";
import type { AdminPiConfig, PiConfig } from "./pi-config.ts";

/** What a declaration says of its file. */
export type ConfigFileOptions<S extends Schema, A extends Schema> = {
	/** `<plugin name>.json` or `<plugin name>.<short>.json`; pi's formats keep theirs (`mcp.json`, `models.json`). */
	readonly name: string;
	readonly format: ConfigFormat;
	/** The Pi's own file, checked per source after `$schema` is dropped. */
	readonly schema: S;
	/** The device policy's sources, when they take another shape; default: `schema`. */
	readonly adminSchema?: A;
	/** What may be shown, by JSON pointer pattern; required: nothing else is ever shown. */
	readonly display: ConfigDisplay;
	/**
	 * The reporters (`<plugin>Plugin.id(short)`) whose report for a generation `pi-roam config check` waits for; a
	 * plugin's reporters report from a running server only.
	 */
	readonly reporters: readonly string[];
};

/**
 * A reporter of a file and who reports it: the base wherever the file is read (`pi-roam config check` with no server
 * too), or only a running server (a plugin's object, the things store, the plugin sources), which an offline check
 * leaves unchecked.
 */
export type ConfigReporter = { readonly id: string; readonly by: "base" | "server" };

/** What the base adds to a source's checked value (`pi.json`'s own rules): the value, or why it is refused. */
export type Refined =
	| {
			readonly ok: true;
			readonly value: JsonValue;
			/** Keys dropped from the value, by pointer, each with its text (reported by the file's base reporter). */
			readonly dropped: readonly { readonly at: string; readonly text: string }[];
	  }
	| { readonly ok: false; readonly problems: readonly { readonly at: string; readonly text: string }[] };

/** A base file's own rules over a source's value that passed its schema (`pi-config.ts`); resolves folders through `realpath`. */
export type Refine = (
	layer: ConfigLayer,
	value: JsonValue,
	source: ConfigSource,
	realpath: (path: string) => Promise<string>,
) => Promise<Refined>;

/** A declared config file as the registry and the reader hold it: its name, format, schemas and display. */
export type ErasedConfigFile = {
	readonly name: string;
	readonly format: ConfigFormat;
	readonly schema: Schema;
	readonly adminSchema: Schema;
	readonly display: ConfigDisplay;
	/**
	 * The schemas of the values a report shows, when the base's refinement changes them (`pi.json`'s Pi layer closes
	 * its open objects); by default the schema and the admin schema. `display`'s "value" patterns are checked on them.
	 */
	readonly shown?: readonly Schema[];
	readonly reporters: readonly ConfigReporter[];
	/** The base's own rules (`pi.json`'s); plugins' files have none. */
	readonly refine?: Refine;
	/** Hints a device policy's unknown key gets, by pointer (`pi.json`'s). */
	readonly hints?: Readonly<Record<string, string>>;
};

/** `ServerConfig`'s attach with the attaching object's read of the declarations (`configFile`'s; not in `/v1`). */
export const ATTACH_DECLARED: unique symbol = Symbol("pi.config-attach-declared");

/** Where a token keeps its declaration. */
export const CONFIG_FILE: unique symbol = Symbol("pi.config-file");

declare const TYPES: unique symbol;

/** A declared config file, erased: what the registry and the reader hold; every `ConfigFileDef` is one. */
export type ConfigFileToken = { readonly name: string; readonly [CONFIG_FILE]: ErasedConfigFile };

/** A declared config file, typed: a token with a covariant phantom of its values' types (given by `defineConfigFile` alone). */
export type ConfigFileDef<T, A> = ConfigFileToken & { readonly [TYPES]: readonly [T, A] };

/** Declares a config file; contribute it from the plugin's facet (`self.contribute(ConfigFiles, [Def])`). */
export function defineConfigFile<S extends Schema, A extends Schema = S>(
	options: ConfigFileOptions<S, A>,
): ConfigFileDef<Static<S>, Static<A>> {
	return declaredFile({
		...options,
		adminSchema: options.adminSchema ?? options.schema,
		reporters: options.reporters.map((id) => ({ id, by: "server" })),
	});
}

/** A token for `file` (the base's `pi.json` with its own rules, a plugin's through `defineConfigFile`). */
export function declaredFile<T, A>(file: ErasedConfigFile): ConfigFileDef<T, A> {
	// Declaration policy: a name is a file name in one folder, never a path.
	if (!/^[A-Za-z0-9][A-Za-z0-9._-]*\.json$/.test(file.name)) throw new Error(`config: ${file.name} is no file name`);
	checkDisplay(file.name, file.display, file.shown ?? [file.schema, file.adminSchema]);
	// The phantom of the values' types exists only in the type: the one place a token becomes a typed definition.
	return { name: file.name, [CONFIG_FILE]: file } as ConfigFileDef<T, A>;
}

/**
 * A token for a file found on disk (an offline check's names): any file name, as no plugin declares it, so no
 * declaration's naming rule applies.
 */
export function foundFile(file: ErasedConfigFile): ConfigFileToken {
	return { name: file.name, [CONFIG_FILE]: file };
}

/** Every declaration of each name, with its plugin, in table order: the reader keeps the incumbent. */
export type ConfigCandidates = ReadonlyMap<
	string,
	readonly { readonly token: ConfigFileToken; readonly plugin: PluginPath }[]
>;

/** The declared config files (the base serves it; a plugin's facet contributes its declarations). */
export const ConfigFiles = defineRegistry<readonly ConfigFileToken[], ConfigCandidates>("pi.config-files", {
	version: 1,
});

/**
 * The config files' declarations by name, each name's declarers in table order (the reader keeps the incumbent, a
 * newcomer is refused at its attach): a name with two declarers is reported.
 */
export function configCandidates(
	table: RegistryTable<readonly ConfigFileToken[]>,
	{ report }: ComposeContext,
): ConfigCandidates {
	const candidates = new Map<string, { readonly token: ConfigFileToken; readonly plugin: PluginPath }[]>();
	for (const { plugin, value } of table) {
		for (const token of value) {
			let declarers = candidates.get(token.name);
			if (declarers === undefined) {
				declarers = [];
				candidates.set(token.name, declarers);
			}
			// Chord's registry rows name their plugin as text: its folder's path in its root.
			declarers.push({ token, plugin: plugin as PluginPath });
		}
	}
	for (const [name, declarers] of candidates) {
		if (declarers.length > 1) {
			report({
				message: `config: ${name} is declared by more than one plugin: the one holding it keeps it`,
				plugins: declarers.map(({ plugin }) => plugin),
			});
		}
	}
	return candidates;
}

/** One source's value as its layer read it: `kept` when its newest bytes failed and its last good value stands. */
export type SourceRead<T> = { readonly source: ConfigSource; readonly value: T; readonly kept: boolean };

/** A layer's state: read (its sources' merged value), absent (no source, confirmed), or unreadable (held, if ever read). */
export type LayerRead<T> =
	| { readonly kind: "read"; readonly value: T; readonly sources: readonly SourceRead<T>[] }
	| { readonly kind: "absent" }
	| {
			readonly kind: "unreadable";
			readonly problems: readonly ConfigProblem[];
			/**
			 * The layer's last `read` value under this declaration since its last confirmed absence, if any (left out when
			 * none: the state is JSON): what a consumer starting late holds.
			 */
			readonly held?: { readonly value: T; readonly sources: readonly SourceRead<T>[] };
	  };

/** A config file's state: both layers of one observation, one generation, and every problem. */
export type ConfigState<T, A> = {
	readonly name: string;
	readonly generation: ConfigGeneration;
	readonly layers: { readonly admin: LayerRead<A>; readonly pi: LayerRead<T> };
	readonly problems: readonly ConfigProblem[];
};

/** An owner's outcome for the entries of one generation: its next report replaces it. */
export type ConfigReport = {
	readonly generation: ConfigGeneration;
	readonly reporter: string;
	readonly entries: readonly ConfigEntryReport[];
};

/** One entry's outcome, value-free but for values the owner validated (`shownValue`). */
export type ConfigEntryReport = {
	/** A JSON pointer into the file's value, inside the reporter's part. */
	readonly at: string;
	/** Absent: about the effective value across layers. */
	readonly layer?: ConfigLayer;
	readonly status: "applied" | "not-applied" | "waiting" | "held" | "next-start";
	/** How the owner combined the layers here. */
	readonly rule?: "strongest" | "union" | "stacked";
	readonly effective?: ShownValue;
	/** For `next-start`: what runs now. */
	readonly running?: ShownValue;
	readonly text: string;
};

/** What `check` answers: each file's report, and whether every file settled and every reporter answered. */
export type ConfigCheck = { readonly files: readonly ConfigFileReport[]; readonly checked: boolean };

/** The reader as the base gives it to server code (`ServerRuntime.config`). */
export type ServerConfig = {
	/** `pi.json`'s state now: always there (the start read it). */
	readonly piConfig: ConfigState<PiConfig, AdminPiConfig>;
	/** A declared file's state now; `undefined` while no declaration of it won. */
	state<T, A>(file: ConfigFileDef<T, A>): ConfigState<T, A> | undefined;
	/**
	 * Follows a file (`self.follow(config.attach(file))`): its state now and every later one. Rejects (`invalid`) for a
	 * declaration that does not hold its name.
	 */
	attach<T, A>(file: ConfigFileDef<T, A>): FollowAttach<ConfigState<T, A>>;
	/**
	 * `configFile`'s attach: the declarations the attaching object read (`ConfigFiles`) taken first, then `attach`.
	 * The reader gets the registry only after the plugins load, while a keeper attaches during it; the key is not in
	 * `/v1`, so only the base's `configFile` hands its read over.
	 */
	[ATTACH_DECLARED]<T, A>(file: ConfigFileDef<T, A>, candidates: ConfigCandidates): FollowAttach<ConfigState<T, A>>;
	/** Whether `generation` is file `name`'s newest: synchronous, for a committing transaction's `tx.check`. */
	current(name: string, generation: ConfigGeneration): boolean;
	/** Keeps `report` beside file `name`'s state; `false` (dropped) when its generation isn't current. */
	report(name: string, report: ConfigReport): boolean;
	/** Observes every declared file again, whatever the watcher said; resolves once each settled. */
	reconcile(context: Context): Promise<void>;
	/** Observes everything again and waits (bounded) for every reporter of the settled generations. */
	check(context: Context): Promise<ConfigCheck>;
	/** Each declared file's report now. */
	reports(context: Context): Promise<readonly ConfigFileReport[]>;
};

/** A config file as an object holds it: bound in its factory, used anywhere after. */
export type ConfigFile<T, A> = {
	/** `self.follow(file.attach)`; rejects for a declaration that does not hold its name. */
	readonly attach: FollowAttach<ConfigState<T, A>>;
	/** Whether `generation` is the file's newest: synchronous, for the committing transaction's `tx.check`. */
	current(generation: ConfigGeneration): boolean;
	/** Keeps `report` beside the state; `false` (dropped) when its generation isn't current. Never makes a generation. */
	report(report: ConfigReport): boolean;
};

/** The config file `file` for this object (call it in a factory: `self.registry` is declared there). */
export function configFile<T, A>(
	self: Pick<Self<PiRoamPrincipal>, "registry">,
	file: ConfigFileDef<T, A>,
): ConfigFile<T, A> {
	const runtime = self.registry(ServerRuntime);
	const candidates: RegistryValue<ConfigCandidates> = self.registry(ConfigFiles);
	return {
		attach: async (observer, context) =>
			runtime.value.config[ATTACH_DECLARED](file, candidates.value)(observer, context),
		current: (generation) => runtime.value.config.current(file.name, generation),
		report: (report) => runtime.value.config.report(file.name, report),
	};
}

/** The error a declaration that does not hold its name gets at its attach. */
export function notDeclarer(name: string, holder: string): Error {
	return invalid("args", `config: ${name} is declared by ${holder}`);
}
