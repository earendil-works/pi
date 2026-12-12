// What a failed sign-in, refresh, request or connection says to a person: a `PluginError` carrying the problem (in plain
// words with what to do, and Radius's own words, a status or a fixed reason as details), which crosses a link as is and
// which `problemOf` reads back; any other failure says what was tried failed, with its words in the details. And what
// the server's log gets of Radius's words about a machine: the bearer redacted.

import { type MessageData, PluginError, type Problem } from "@earendil-works/p4/v1";
import { radiusPlugin } from "./plugin.ts";

/** The code of the plugin's errors. */
const CODE = radiusPlugin.id("problem");

/** What signed out says to an agent or a log, with the fix. */
export const SIGNED_OUT_FIX =
	"this Pi isn't signed in to Radius: an owner signs it in on the Radius thing's Settings, in Global";

/** What remote access off says to an agent or a log, with the fix. */
export const REMOTE_OFF_FIX =
	"remote access is off: an owner turns on Register this Pi with Radius under Remote access, in the Radius thing's Settings in Global";

/** An error saying `message`, with `details` (what Radius or pi-env said; `""`: none). */
export function radiusError(message: MessageData, details: string): PluginError {
	const problem: Problem = { message, details };
	return new PluginError(
		CODE,
		details === "" ? `radius: ${message.key}` : `radius: ${message.key}: ${details}`,
		problem,
	);
}

/** The problem `error` is: its own when it is the plugin's, else `otherwise` with its words. */
export function problemOf(error: unknown, otherwise: MessageData): Problem {
	// The plugin's own errors carry their problem as details (`radiusError`).
	if (error instanceof PluginError && error.code === CODE) return error.details as Problem;
	const text = error instanceof Error ? error.message : String(error);
	return { message: otherwise, details: text.trim() };
}

/** `text` with `bearer`, and any other bearer it names, left out: for the server's log. */
export function redacted(text: string, bearer: string): string {
	return (bearer === "" ? text : text.replaceAll(bearer, "[redacted]")).replace(/Bearer\s+\S+/gi, "Bearer [redacted]");
}
