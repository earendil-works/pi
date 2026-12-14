// What a failed sign-in, request or channel says to a person: a `PluginError` carrying the problem (in plain
// words with what to do, and Radius's own words, a status or a fixed reason as details), which crosses a link as is and
// which `problemOf` reads back; any other failure says what was tried failed, with its words in the details. What the
// server's log gets of Radius's words about a machine: the bearer redacted; of what pi-ai's Radius flow threw (a sign-in,
// a refresh, an account's request auth): its kind only (`nameOf`).

import { type MessageData, PluginError, type Problem } from "@earendil-works/p4/v1";
import { ModelsError } from "@earendil-works/p4/v1/server";
import { radiusPlugin } from "./plugin.ts";

/** The code of the plugin's errors. */
const CODE = radiusPlugin.id("problem");

/** What signed out says to an agent or a log, with the fix. */
export const SIGNED_OUT_FIX = "This Pi isn't signed in to Radius. An owner signs it in at Settings → Radius.";

/** What remote access off says to an agent or a log, with the fix. */
export const REMOTE_OFF_FIX = "Remote access is off. An owner turns it on at Settings → Radius.";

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

/** `text` without `bearer`, other bearers or echoed channel tickets: for the server's log. */
export function redacted(text: string, bearer: string): string {
	return (bearer === "" ? text : text.replaceAll(bearer, "[redacted]"))
		.replace(/Bearer\s+\S+/gi, "Bearer [redacted]")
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
