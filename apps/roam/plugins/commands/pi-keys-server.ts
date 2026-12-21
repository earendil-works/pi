// The Pi's and the device policy's `keybindings.json` on the server (target §21, "Commands and keys"), read through the
// base's config reader (`configFile`, target §28): live (an edit reaches every page as it is saved), comments and
// trailing commas taken, a half-written save waited out. Each layer applies apart, the device policy's below the Pi's,
// never a deep merge of the two: each layer's entries are checked on their own (`entriesOf`), a bad one skipped. A layer
// that can't be read applies its last good changes since the server's start (`held`), else none. A host-lifetime object
// reports the skipped entries of every generation (`pi-roam config check` waits for it), also while no page holds the
// keys; the pages follow the changes (`PiKeys`, every person signed in), owners how each layer stands (`PiKeysFile`).

import {
	type Admission,
	allow,
	configSourceText,
	constant,
	contribute,
	deny,
	type FacetHost,
	type PiRoamPrincipal,
} from "@earendil-works/pi-roam/v1";
import {
	admitOwner,
	type ConfigEntryReport,
	type ConfigState,
	configFile,
	type LayerRead,
} from "@earendil-works/pi-roam/v1/server";
import { type Entries, entriesOf } from "./keybindings-file.ts";
import { KEYS_REPORTER, KeybindingsFile } from "./own.server.ts";
import { type KeysLayerStatus, PiKeys, PiKeysFile, type StoredChanges, statusV1 } from "./own.ts";

/** The file's state as the reader gives it: both layers, raw entries by command id. */
type KeysState = ConfigState<Record<string, unknown>, Record<string, unknown>>;

/** A layer of it. */
type KeysLayer = LayerRead<Record<string, unknown>>;

/** Serves the file's objects on `host` (the facet contributes its declaration, `KeybindingsFile`). */
export function servePiKeys(host: FacetHost<PiRoamPrincipal>): void {
	// Host-lifetime: each generation reported, also while no page holds the keys.
	contribute(host, KEYS_REPORTER, (own) => {
		const file = configFile(own, KeybindingsFile);
		own.on(own.follow(file.attach), ({ value: state }) => {
			file.report({ generation: state.generation, reporter: KEYS_REPORTER, entries: reportOf(state) });
		});
	});
	host.serve(
		PiKeys,
		(_params, _principal, _admitted, own) => {
			const state = own.follow(configFile(own, KeybindingsFile).attach);
			return {
				keys: own.derive([state], ([now]) => changesOf(now.layers.pi)),
				admin: own.derive([state], ([now]) => changesOf(now.layers.admin)),
			};
		},
		{
			// Every person signed in reads the Pi's keys: they are the defaults everyone starts from.
			admit: (_params, principal) =>
				constant(principal.kind === "person" ? allow({ person: principal.person }) : NOT_PERSON),
			// Version 1 has `keys` alone: a page from before reads the Pi's layer.
			accepts: { 1: {} },
		},
	);
	host.serve(
		PiKeysFile,
		(_params, _principal, _admitted, own) => {
			const state = own.follow(configFile(own, KeybindingsFile).attach);
			return {
				layers: own.derive([state], ([now]) => ({
					admin: statusOf(now.layers.admin),
					pi: statusOf(now.layers.pi),
				})),
			};
		},
		{
			admit: admitOwner,
			// Version 1 showed the Pi's layer as a path and a status.
			accepts: {
				1: {
					state: {
						path: ({ layers }) => statusV1(layers.pi).path,
						status: ({ layers }) => statusV1(layers.pi).status,
					},
				},
			},
		},
	);
}

/** The entries a layer applies: its value's, its last good value's while unreadable, none when absent. */
function entriesOfLayer(layer: KeysLayer): Entries {
	switch (layer.kind) {
		case "read":
			return entriesOfValue(layer.value);
		case "absent":
			return NO_ENTRIES;
		case "unreadable":
			return layer.held === undefined ? NO_ENTRIES : entriesOfValue(layer.held.value);
	}
}

/** Each layer value's entries, read once per value: the reporter, every holder's keys and the owners' status share them. */
const entriesByValue = new WeakMap<object, Entries>();

/** `value`'s entries (`entriesOf`), once per value. */
function entriesOfValue(value: Record<string, unknown>): Entries {
	let entries = entriesByValue.get(value);
	if (entries === undefined) {
		entries = entriesOf(value);
		entriesByValue.set(value, entries);
	}
	return entries;
}

/** The changes a layer applies. */
function changesOf(layer: KeysLayer): StoredChanges {
	return entriesOfLayer(layer).changes;
}

/**
 * The plugin's report of a generation: per layer, each entry skipped (`not-applied`, at its command, with why), and a
 * layer that can't be read whose last good changes apply (`held`); nothing when all is well.
 */
function reportOf(state: KeysState): ConfigEntryReport[] {
	const entries: ConfigEntryReport[] = [];
	for (const layer of ["admin", "pi"] as const) {
		const read = state.layers[layer];
		for (const [command, reason] of Object.entries(entriesOfLayer(read).skipped)) {
			entries.push({ at: pointerOf(command), layer, status: "not-applied", text: `skipped: ${reason}` });
		}
		if (read.kind === "unreadable" && read.held !== undefined) {
			entries.push({ at: "/", layer, status: "held", text: "its last good keys apply" });
		}
	}
	return entries;
}

/** How a layer stands, for its owners. */
function statusOf(layer: KeysLayer): KeysLayerStatus {
	switch (layer.kind) {
		case "read":
			return {
				kind: "read",
				paths: layer.sources.map(({ source }) => configSourceText(source)),
				kept: layer.sources.some(({ kept }) => kept),
				skipped: entriesOfValue(layer.value).skipped,
			};
		case "absent":
			return { kind: "absent" };
		case "unreadable":
			return {
				kind: "unreadable",
				paths: layer.problems.map(({ source }) => configSourceText(source)),
				problems: layer.problems.map(({ text }) => text),
				held: layer.held !== undefined,
			};
	}
}

/** A command id as a JSON pointer's segment. */
function pointerOf(command: string): string {
	return `/${command.replaceAll("~", "~0").replaceAll("/", "~1")}`;
}

const NO_ENTRIES: Entries = { changes: {}, skipped: {} };

const NOT_PERSON: Admission<never> = deny("commands: only a person has keys");
