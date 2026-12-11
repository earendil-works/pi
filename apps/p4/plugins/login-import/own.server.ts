// The login import's own names for its server facet: not its public API, so no other plugin imports them.

import { arr, method, nul, obj, str, union } from "@earendil-works/p4/v1";
import { loginImportPlugin } from "./plugin.ts";

/** The login import as a follower of the login shell's variables (`ShellEnv.follow`, `ShellVariableFollowers`). */
export const ENV_FOLLOWER = loginImportPlugin.id("env-logins");

/**
 * Following the environment variables of the logins the import made from them, one object for the server: it follows
 * every variable a login follows (`EnvLogins.variables`), from its start and again at each `refresh` (after an
 * import made logins); `changed` takes a variable's value as the login shell has it now (`null`: not set) to the
 * logins following it (`EnvLogins.keyChanged`); `notFollowed` takes that variables are not followed any more (until
 * the server starts again) to the providers plugin (`EnvLogins.notFollowed`), whose logins then say so. Server code of
 * this plugin only.
 */
export const EnvFollow = loginImportPlugin.local("env-follow", {
	version: 1,
	params: {},
	members: {
		refresh: method(obj({})),
		changed: method(obj({ variable: str(), value: union([str(), nul()]) })),
		notFollowed: method(obj({ variables: arr(str()) })),
	},
});
