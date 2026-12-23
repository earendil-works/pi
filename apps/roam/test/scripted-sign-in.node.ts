// Driving the scripted sign-in (`test/plugins/scripted-sign-in`) from a component test: what its starts do, and what the
// attempt started last does next. The test file names the plugin (`// roam-test: plugins`).

import { BACKGROUND_CONTEXT as context, type PersonId, type ThingId } from "@earendil-works/pi-roam/v1";
import type { Attempt, AttemptId } from "@earendil-works/pi-roam/v1/auth";
import { CredentialSignIns } from "@earendil-works/pi-roam/v1/server/auth";
import { caseServer } from "@earendil-works/pi-roam/v1/testing";
import {
	SCRIPTED_FLOW,
	type ScriptedNotice,
	SignInDriver,
	type SignInScript,
} from "./plugins/scripted-sign-in/contract.ts";

const driver = () => caseServer().host.get(SignInDriver, {}, context);

/** Has the starts from now on do `script`. */
export async function signInDoes(script: SignInScript): Promise<void> {
	await (await driver()).script({ script }, context);
}

/** Has the attempt started last tell `notice`. */
export async function signInTells(notice: ScriptedNotice): Promise<void> {
	await (await driver()).tells({ notice }, context);
}

/** Finishes the attempt started last. */
export async function signInFinishes(): Promise<void> {
	await (await driver()).finishes({}, context);
}

/** `person`'s attempt on the server now. */
export async function attemptOf(person: PersonId): Promise<Attempt | null> {
	return (await caseServer().host.get(CredentialSignIns, { person }, context)).attempt.value;
}

/** Starts `person`'s sign-in by `method` for `target` inside `thing`, as the thing's own server code does. */
export async function startedFor(
	person: PersonId,
	{ method, thing, target }: { readonly method: string; readonly thing: ThingId; readonly target: string },
): Promise<AttemptId> {
	const signIns = await caseServer().host.get(CredentialSignIns, { person }, context);
	return signIns.start({ flow: SCRIPTED_FLOW, method, thing, target: { key: target, value: null } }, context);
}
