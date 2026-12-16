// Pi's session defaults from the config files (target §4 "Device policy: a seeded kind's values and locks"; the
// defaults kind's `policy.value`): `pi.json`'s `kinds["pi.sessions.defaults"].value` sets Pi's defaults thing, field by
// field, pushed when the file's field changes. A file names the model's provider and a location's machine by id or by
// key (`{ "thing": "pi.providers.anthropic:anthropic" }`, `{ "thing": "pi.environments.this-device" }`); `convert`
// resolves the key (a seeded thing not made yet: waiting on it) and places a folder on its machine, so the stored form
// is the one the store writes. Session defaults take no lock: they are defaults, a person's change stands.

import {
	type Ctx,
	type JsonValue,
	lit,
	type MessageData,
	type NamedThing,
	namedThing,
	nul,
	obj,
	type P4Principal,
	ThingByKey,
	TypedPath,
	union,
	until,
} from "@earendil-works/p4/v1";
import { MachineId } from "@earendil-works/p4/v1/environments";
import { MODEL_CHOICE_REST } from "@earendil-works/p4/v1/harness";
import { ProviderId } from "@earendil-works/p4/v1/providers";
import {
	type Converted,
	type FieldInput,
	type FieldValues,
	keyedThingId,
	OneThing,
	Things,
} from "@earendil-works/p4/v1/server";
import { placedLocation } from "@earendil-works/p4/v1/server/environments";
import type { LocationChoiceOrNull, ModelChoiceOrNull, SESSION_DEFAULTS_FIELDS } from "./contract.ts";
import { messages } from "./messages.ts";

/** A model choice as a file writes it: its provider by id or by key. */
const FileModelChoice = union([nul(), obj({ provider: union([ProviderId, ThingByKey]), ...MODEL_CHOICE_REST })]);

/** A machine as a file names it: by id or by key. */
const FileMachine = union([MachineId, ThingByKey]);

/** A location choice as a file writes it: a folder as typed on a machine named by id or key, or a scratch folder. */
const FileLocationChoice = union([
	nul(),
	obj({ kind: lit("folder"), location: obj({ machine: FileMachine, folder: TypedPath }) }),
	obj({ kind: lit("scratch"), machine: FileMachine }),
]);

/** The file's form of the fields that differ from the stored one (`policy.value.file`). */
export const DEFAULTS_FILE_FIELDS = { model: FileModelChoice, location: FileLocationChoice };

/** The session defaults' stored values, by field. */
type Values = FieldValues<typeof SESSION_DEFAULTS_FIELDS>;

/**
 * Each field of `inputs` in its stored form (`policy.value.convert`): the model's provider and a location's machine
 * resolved, a folder placed; Shared and Opens with as given (their file form is the stored one, checked in the
 * compile).
 */
export async function convertDefaults(
	{ model, location, shared, opensWith }: { readonly [K in keyof Values]?: FieldInput },
	ctx: Ctx<P4Principal>,
): Promise<{ readonly [K in keyof Values]?: Converted<Values[K]> }> {
	return {
		...(model === undefined
			? {}
			: { model: model.kind === "invalid" ? leftOut(model) : await modelOf(model.value, ctx) }),
		...(location === undefined
			? {}
			: { location: location.kind === "invalid" ? leftOut(location) : await locationOf(location.value, ctx) }),
		...(shared === undefined
			? {}
			: {
					shared:
						shared.kind === "invalid" ? leftOut(shared) : { kind: "converted", value: shared.value as boolean },
				}),
		...(opensWith === undefined
			? {}
			: {
					opensWith:
						opensWith.kind === "invalid"
							? leftOut(opensWith)
							: { kind: "converted", value: opensWith.value as Values["opensWith"] },
				}),
	};
}

/** A field the compile left out, left out with its reason. */
function leftOut(input: Extract<FieldInput, { kind: "invalid" }>): Converted<never> {
	return { kind: "leftOut", why: input.why };
}

/** The model choice file value `value` (checked against `FileModelChoice`) in its stored form. */
async function modelOf(value: JsonValue, ctx: Ctx<P4Principal>): Promise<Converted<ModelChoiceOrNull>> {
	if (value === null) return { kind: "converted", value: null };
	// Checked against `FileModelChoice` in the compile.
	const choice = value as { provider: string | ThingByKey; model: string; thinking: string };
	const provider = await idOf(choice.provider, ctx);
	if (provider.kind !== "converted") return provider;
	return {
		kind: "converted",
		value: { ...choice, provider: provider.value } as Exclude<ModelChoiceOrNull, null>,
	};
}

/** The location choice file value `value` (checked against `FileLocationChoice`) in its stored form: a folder placed. */
async function locationOf(value: JsonValue, ctx: Ctx<P4Principal>): Promise<Converted<LocationChoiceOrNull>> {
	if (value === null) return { kind: "converted", value: null };
	// Checked against `FileLocationChoice` in the compile.
	const choice = value as
		| { kind: "folder"; location: { machine: string | ThingByKey; folder: string } }
		| { kind: "scratch"; machine: string | ThingByKey };
	const machine = await idOf(choice.kind === "folder" ? choice.location.machine : choice.machine, ctx);
	if (machine.kind !== "converted") return machine;
	const id = machine.value as MachineId;
	if (choice.kind === "scratch") return { kind: "converted", value: { kind: "scratch", machine: id } };
	try {
		const pi = await (await ctx.get(Things, {})).pi({}, ctx);
		// Placed as the store writes a folder: as the machine spells it (a link resolved, a Windows spelling made one).
		const location = await placedLocation(pi, { machine: id, folder: choice.location.folder }, ctx);
		return { kind: "converted", value: { kind: "folder", location } };
	} catch {
		return { kind: "leftOut", why: NOT_PLACED };
	}
}

/** Why a folder from a file isn't written: its machine couldn't place it (missing, unreachable, not a folder). */
const NOT_PLACED: MessageData = messages.message("defaultsFolderNotPlaced");

/**
 * The thing a file names (`named`: an id as written, or by key) as an id: a keyed thing's derived from Pi's id, a
 * seeded one's read once (not made yet: waiting on its kind), one whose key doesn't read: left out.
 */
async function idOf(named: string | ThingByKey, ctx: Ctx<P4Principal>): Promise<Converted<string>> {
	// The file's value is an id or a key, as its schema said (a trust boundary: a file).
	if (typeof named === "string") return { kind: "converted", value: named };
	const read: NamedThing = namedThing(named);
	switch (read.kind) {
		case "invalid":
			return { kind: "leftOut", why: messages.message("defaultsNotAThing") };
		case "keyed":
			return { kind: "converted", value: keyedThingId(await (await ctx.get(Things, {})).pi({}, ctx), read) };
		case "seeded": {
			const one = await ctx.get(OneThing, { kind: read.thingKind });
			const thing = await until(one.thing, () => true, ctx);
			return thing === "" ? { kind: "waiting", on: read.thingKind } : { kind: "converted", value: thing };
		}
	}
}
