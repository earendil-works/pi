// A kind's tests' helpers only built-ins use, beside `/v1/testing`'s `kindServer`: the kind server's maker (`BY`) and a
// person it makes an Editor (`editorIn`), its variant with the whole test host and a choice of telemetry
// (`kindServerOn`), a person's principal, a refusal's message key, the session's objects a shaping part gets on
// this tier, a seeded kind's value hooks as registered (`valueHooksOf`, what Pi's pushes call), and waits for a lock
// on a kind to be in force (`lockedOn`), held closed (`heldClosedOn`), or in force again for a new registration after a
// reload (`lockedAnewOn`, with `lockRegistration`).

import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type Host,
	isChordError,
	type KindName,
	type PiRoamPrincipal,
	type ThingId,
	until,
} from "@earendil-works/pi-roam/v1";
import type { FieldInput } from "@earendil-works/pi-roam/v1/server";
import { within } from "@earendil-works/pi-roam/v1/testing";
import { messageKey } from "../../src/api/v1/testing/kind-server.ts";
import { KindHooks, PolicySnapshots } from "../../src/things/contract.server.ts";

/** A person's principal. */
export type { PagePerson as Person } from "@earendil-works/pi-roam/v1/testing";
export { BY, editorIn, kindServerOn, workerObjects } from "../../src/api/v1/testing/kind-server.ts";

/** A refusal's message key (`forbidden` only), else what failed: for a case naming its rule's assertion. */
export function refusalKey(error: unknown): string {
	if (!isChordError(error) || error.code !== "forbidden") return String(error);
	return String(messageKey(error));
}

/** Kind `kind`'s value hooks (`policy.value`) as registered on `host`: each run as server code, in a root of its own. */
export async function valueHooksOf(host: Host<PiRoamPrincipal>, kind: KindName) {
	const value = (await host.registry(KindHooks, context)).value.get(kind)?.value.policy?.value;
	if (value === undefined) throw new Error(`${kind} takes no values`);
	const run = <T>(fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>) => host.root(fn, context);
	return {
		fields: value.fields,
		read: (thing: ThingId) => run((ctx) => value.read(thing, ctx)),
		apply: (thing: ThingId, given: Record<string, unknown>) => run((ctx) => value.apply(thing, given, ctx)),
		/** `convert`'s answer (`undefined`: the kind has none, so each given field goes as it is). */
		convert: (thing: ThingId, inputs: Readonly<Record<string, FieldInput>>) =>
			run(async (ctx) => (value.convert === undefined ? undefined : value.convert(thing, inputs, ctx))),
	};
}

/** Waits until a lock from the config files on kind `kind` is in force on `host` (`what` names the wait). */
export async function lockedOn(host: Host<PiRoamPrincipal>, kind: KindName, what: string): Promise<void> {
	const snapshot = await host.registry(PolicySnapshots, context);
	await until(snapshot, (now) => now?.locked.has(kind) === true, within(what, context));
}

/** Waits until a lock from the config files on kind `kind` is held closed on `host` (`what` names the wait). */
export async function heldClosedOn(host: Host<PiRoamPrincipal>, kind: KindName, what: string): Promise<void> {
	const snapshot = await host.registry(PolicySnapshots, context);
	await until(snapshot, (now) => now?.gates.get(kind)?.kind === "heldClosed", within(what, context));
}

/** The registration kind `kind`'s lock on `host` is in force for now (`undefined`: not in force). */
export async function lockRegistration(host: Host<PiRoamPrincipal>, kind: KindName): Promise<unknown> {
	return (await host.registry(PolicySnapshots, context)).value?.locked.get(kind)?.registration;
}

/**
 * Waits until kind `kind`'s lock on `host` is in force for a registration other than `before` (a reload of its plugin
 * gated the new one, which came in force again; `what` names the wait).
 */
export async function lockedAnewOn(
	host: Host<PiRoamPrincipal>,
	kind: KindName,
	before: unknown,
	what: string,
): Promise<void> {
	const snapshot = await host.registry(PolicySnapshots, context);
	await until(
		snapshot,
		(now) => {
			const entry = now?.locked.get(kind);
			return entry !== undefined && entry.registration !== before;
		},
		within(what, context),
	);
}
