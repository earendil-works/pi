// What a failed sign-in, request or channel says to a person: a `PluginError` carrying the problem in plain words with
// what to do, Radius's own words as details; it crosses a link as is. The server's log gets Radius's words about a
// machine with the bearer redacted, and of what pi-ai's Radius flow threw only its kind. A check of Radius's models
// (`gateway-models.ts`) shows the gateway's answer with the bearer redacted, in the log and in a refused Refresh, unlike
// the flow's errors.

import {
	contribute,
	type FacetHost,
	type MessageData,
	type PiRoamPrincipal,
	PluginError,
	type Problem,
	type RegistryValue,
} from "@earendil-works/pi-roam/v1";
import { ModelsError } from "@earendil-works/pi-roam/v1/server";
import { ProviderTexts } from "@earendil-works/pi-roam/v1/server/providers";
import { radiusPlugin } from "./plugin.ts";

/** The code of the plugin's errors. */
const CODE = radiusPlugin.id("problem");

/** What signed out says to an agent or a log, with the fix. */
export const SIGNED_OUT_FIX =
	"This Pi isn't signed in to Radius. An owner signs it in under Global → Radius connection.";

/** What remote access off says to an agent or a log, with the fix. */
export const REMOTE_OFF_FIX = "Remote access is off. An owner turns it on under Global → Radius connection.";

/** An error saying `message`, with `details` (what Radius or pi-env said; `""`: none). */
export function radiusError(message: MessageData, details: string): PluginError {
	const problem: Problem = { message, details };
	return new PluginError(
		CODE,
		details === "" ? `radius: ${message.key}` : `radius: ${message.key}: ${details}`,
		problem,
	);
}

/** Whether `error` is one of the plugin's own: a problem in fixed words (`radiusError`). */
export function isRadiusError(error: unknown): error is PluginError {
	return error instanceof PluginError && error.code === CODE;
}

/** The problem `error` is: its own when it is the plugin's, else `otherwise` with its words. */
export function problemOf(error: unknown, otherwise: MessageData): Problem {
	// The plugin's own errors carry their problem as details (`radiusError`).
	if (isRadiusError(error)) return error.details as Problem;
	const text = error instanceof Error ? error.message : String(error);
	return { message: otherwise, details: text.trim() };
}

/** The providers plugin's texts while it runs (`followTexts`): Radius works without it, and then shows no answer. */
let texts: RegistryValue<ProviderTexts> | undefined;

/** Reads the providers plugin's texts for `redacted`, on `host`. */
export function followTexts(host: FacetHost<PiRoamPrincipal>): void {
	contribute(host, radiusPlugin.id("texts"), (self) => {
		const now = self.registry(ProviderTexts);
		self.open(
			async () => {
				texts = now;
			},
			() => {
				if (texts === now) texts = undefined;
			},
		);
	});
}

/**
 * `text` without `bearer`, other bearers (`ProviderTexts`) or echoed channel tickets: for the server's log. Left out
 * whole while the providers plugin, which knows what to take out, isn't there.
 */
export function redacted(text: string, bearer: string): string {
	let now: ProviderTexts | undefined;
	try {
		now = texts?.value;
	} catch {
		// Its provider went: no value.
	}
	if (now === undefined) return "[its answer is left out: the model providers plugin is off]";
	return now
		.redacted({ text, secret: bearer })
		.replace(/((?:x-radius-channel-ticket|channel_ticket)"?\s*:)[^\r\n]*/gi, "$1 [redacted]");
}

/** pi-ai's `ModelsError` codes: fixed texts, the only part of a thrown value that is shown or logged. */
const CODES: ReadonlySet<unknown> = new Set([
	"model_source",
	"model_validation",
	"provider",
	"stream",
	"auth",
	"oauth",
]);

/**
 * A thrown value as it may be shown and logged: pi-ai's `ModelsError` by its code, anything else as an error. pi-ai's
 * flow errors carry what the gateway answered (its `error_description`, a whole body), and its fields may throw.
 */
export function nameOf(error: unknown): string {
	try {
		if (error instanceof ModelsError && CODES.has(error.code)) return `ModelsError(${error.code})`;
	} catch {
		// A value whose field throws: named as any other.
	}
	return "an error";
}
