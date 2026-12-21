// The Pi's backup from the config files (target §4 "Device policy: a seeded kind's values and locks"; the backup kind's
// `policy.value`): `pi.json`'s `kinds["pi.backup.backup"]` sets whether the Pi is backed up and where to, field by
// field, and may lock either (a lock withholds no tick: only the fields it names are fixed). A target is written in its
// stored form (`{ type, settings }`): a folder's machine may be named by key (resolved to its id), a Radius target
// must name its organization (else left out: what it would store can't be known without opening it). `enabled: true`
// waits for a valid target: with a target the files set and not pushed yet, it goes only once the target converts, and
// `apply` writes it only after the target was written. `apply` writes in order: off first, then the target (opened and
// checked by the store), then on; a newer pick of the owner's winning answers the target overtaken.

import {
	bool,
	type Ctx,
	checkValue,
	isChordError,
	type JsonValue,
	type MessageData,
	nul,
	type PiRoamPrincipal,
	type Reference,
	ThingByKey,
	union,
	until,
} from "@earendil-works/pi-roam/v1";
import { type Applied, type Converted, type FieldInput, thingNamed } from "@earendil-works/pi-roam/v1/server";
import { TargetChoice } from "./contract.ts";
import { messages } from "./messages.ts";
import type { BackupStore } from "./store.ts";

/** The backup's settable fields, as stored: whether it runs, and where to (`null`: nowhere). */
export const BACKUP_FIELDS = { enabled: bool(), target: union([TargetChoice, nul()]) };

/** The fields' values. */
type Values = { readonly enabled: boolean; readonly target: TargetChoice | null };

/** The backup store as the hooks reach it. */
type Store = Reference<typeof BackupStore>;

/** Each field of `inputs` in its stored form (see the file's head). */
export async function convertBackup(
	{ enabled, target }: { readonly enabled?: FieldInput; readonly target?: FieldInput },
	ctx: Ctx<PiRoamPrincipal>,
): Promise<{ readonly enabled?: Converted<boolean>; readonly target?: Converted<TargetChoice | null> }> {
	const place =
		target === undefined
			? undefined
			: target.kind === "invalid"
				? ({ kind: "leftOut", why: target.why } as const)
				: await targetOf(target.value, ctx);
	return {
		...(place === undefined ? {} : { target: place }),
		...(enabled === undefined ? {} : { enabled: enabledOf(enabled, target, place) }),
	};
}

/**
 * `enabled` as converted: left out with the compile's reason; off always; on once the target it would run to is valid
 * (none the files set, one pushed already, or one that converts now), else waiting or left out as the target is.
 */
function enabledOf(
	enabled: FieldInput,
	target: FieldInput | undefined,
	place: Converted<TargetChoice | null> | undefined,
): Converted<boolean> {
	if (enabled.kind === "invalid") return { kind: "leftOut", why: enabled.why };
	// Checked against `bool()` in the compile.
	const on = enabled.value as boolean;
	if (!on || target === undefined || (target.kind === "given" && target.recorded))
		return { kind: "converted", value: on };
	if (target.kind === "invalid") return { kind: "leftOut", why: WAITS_FOR_TARGET };
	if (place?.kind === "waiting") return place;
	if (place?.kind === "leftOut") return { kind: "leftOut", why: WAITS_FOR_TARGET };
	return { kind: "converted", value: on };
}

/** Why `enabled: true` isn't pushed: the target it would back up to isn't valid. */
const WAITS_FOR_TARGET: MessageData = messages.message("policyWaitsForTarget");

/**
 * Target file value `value` (checked against `TargetChoice` or `null`) in its stored form: a folder's machine named by
 * key resolved; a Radius target without its organization left out.
 */
async function targetOf(value: JsonValue, ctx: Ctx<PiRoamPrincipal>): Promise<Converted<TargetChoice | null>> {
	if (value === null) return { kind: "converted", value: null };
	// Checked against `TargetChoice` in the compile; its settings are the target type's (a trust boundary: a file).
	const choice = value as { type: string; settings: unknown };
	const settings = (typeof choice.settings === "object" && choice.settings !== null ? choice.settings : {}) as Record<
		string,
		unknown
	>;
	if (choice.type === "radius" && typeof settings.organization !== "string")
		return { kind: "leftOut", why: messages.message("policyNameOrganization") };
	if (choice.type === "folder" && typeof settings.machine === "object" && settings.machine !== null) {
		// A file's reference: only a well-formed one is resolved, any other leaves the target out, never its siblings.
		if (checkValue(ThingByKey, settings.machine) !== undefined)
			return { kind: "leftOut", why: messages.message("policyMachineByKey") };
		const machine = await thingNamed(settings.machine as ThingByKey, ctx);
		if (machine.kind !== "converted") return machine;
		return { kind: "converted", value: { type: choice.type, settings: { ...settings, machine: machine.value } } };
	}
	return { kind: "converted", value: { type: choice.type, settings: choice.settings as TargetChoice["settings"] } };
}

/** The backup's fields as the store holds them now: the target without its own id. */
export async function readBackup(store: Store, ctx: Ctx<PiRoamPrincipal>): Promise<Values> {
	const enabled = await until(store.enabled, () => true, ctx);
	const chosen = await until(store.target, () => true, ctx);
	return {
		enabled,
		// A target's settings are its type's, JSON as stored.
		target: chosen === null ? null : { type: chosen.type, settings: chosen.settings as TargetChoice["settings"] },
	};
}

/** Writes `values` through the store in order (see the file's head); answers each field given. */
export async function applyBackup(
	store: Store,
	values: Partial<Values>,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<{ readonly enabled?: Applied; readonly target?: Applied }> {
	const answers: { enabled?: Applied; target?: Applied } = {};
	if (values.enabled === false) answers.enabled = await written(() => store.setEnabled(false, ctx));
	if (values.target !== undefined) answers.target = await written(() => store.setTarget(values.target!, ctx));
	if (values.enabled === true)
		answers.enabled =
			answers.target === undefined || answers.target.kind === "written"
				? await written(() => store.setEnabled(true, ctx))
				: {
						kind: "failed",
						why: WAITS_FOR_TARGET,
						retry: answers.target.kind === "failed" && answers.target.retry,
					};
	return answers;
}

/**
 * How write `write` went: written; overtaken when a newer pick of the owner's was saved first; failed otherwise,
 * value-free (a target that didn't open is tried again later, a lock's refusal and the rest are not).
 */
async function written(write: () => Promise<unknown>): Promise<Applied> {
	try {
		await write();
		return WRITTEN;
	} catch (error) {
		const key = isChordError(error)
			? (error.details as { message?: { key?: string } } | undefined)?.message?.key
			: undefined;
		if (key === "targetSuperseded") return OVERTAKEN;
		return { kind: "failed", why: messages.message("policyTargetFailed"), retry: !isChordError(error, "forbidden") };
	}
}

/** A field written, or a newer owner's write that won. */
const WRITTEN: Applied = { kind: "written" };
const OVERTAKEN: Applied = { kind: "overtaken" };
