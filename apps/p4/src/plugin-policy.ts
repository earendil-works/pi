// The admin's plugins section (device policy): its schema and the hints for the keys it doesn't take.

import { arr, bool, obj, opt, str, union } from "@earendil-works/chord";

/** One `allowSources` entry, matched against a source's key, never its version or ref. */
const SourcePattern = union([
	obj({ npm: str() }), // "@acme/*", "@acme/polls", "polls": `*` within one part
	obj({ git: str() }), // "github.com/acme/*": host, then path segments; `*` within one segment
	obj({ folder: str() }), // "/opt/acme": absolute; this real path and below
]);

/** The `plugins` section of an admin's pi.json: closed, so any other key is a schema error that refuses the start. */
export const AdminPluginsSection = obj({
	ownFolder: opt(bool()),
	sources: opt(arr(str())),
	allowSources: opt(arr(SourcePattern)),
	required: opt(arr(str())),
	deny: opt(arr(str())),
});

/** The hint the schema error carries for an unknown key at these pointers of the admin's file. */
export const ADMIN_PLUGINS_HINTS: ReadonlyMap<string, string> = new Map([
	["/plugins/on", "use required (always loads); only the Pi's own pi.json has on and off"],
	["/plugins/off", "use deny (never loads); only the Pi's own pi.json has on and off"],
	["/plugins/updateChecks", "updateChecks is the Pi's own setting, in its pi.json"],
]);
