// The shell environment plugin's contract for server code (`@earendil-works/p4/v1/server/shell-env`): the environment
// variables of the login shell on the server's machine (what a terminal the owner opens has, not the server's own
// `process.env`, which nothing here writes). `ShellEnv` reads some now; the followers server code contributes
// (`ShellVariableFollowers`) each say which variables they follow, and are told when one of them changes, and whether
// they are followed. Values reach only the server code that asked: never a page, a worker, a log or a trace.

import {
	arr,
	type Ctx,
	map,
	method,
	type NativeWatchable,
	obj,
	type P4Principal,
	str,
	type TableItem,
} from "@earendil-works/p4/v1";
import { shellEnvPlugin } from "./plugin.ts";

/**
 * Server code following variables: its name (`follower`, one of its plugin's: `<plugin>Plugin.id(short)`), the
 * variables it follows (`names`, live: the shell environment plugin follows the union of every follower's), what it
 * does when one of them is read with another value than before, or for the first time (`value`: `undefined` while it
 * is not set), and which of them are not followed now (`notFollowed`, all of them; none: every one is). A follower is
 * told `notFollowed` when it starts following, and with every name when the watch failed twice: its changes are not
 * picked up then, until the shell environment object starts again (a reload of the plugin, the server's start). A
 * follower replaced in the registry (its plugin reloaded) is a new one: it is told every value already read of its
 * names, and the one it replaced nothing more. Each call has the shell environment object's context.
 */
export type ShellVariableFollower = {
	readonly follower: string;
	readonly names: NativeWatchable<readonly string[]>;
	changed(name: string, value: string | undefined, ctx: Ctx<P4Principal>): Promise<void>;
	notFollowed(names: readonly string[], ctx: Ctx<P4Principal>): Promise<void>;
};

/** The followers, by name: the first by plugin name keeps a name, a second is reported. */
export const ShellVariableFollowers = shellEnvPlugin.registry<
	readonly ShellVariableFollower[],
	ReadonlyMap<string, TableItem<ShellVariableFollower>>
>("followers", { version: 2 });

/**
 * The login shell's environment on the server's machine, one object for the server. `read` runs the shell now for
 * `names` and answers the values of those set (an unset one absent). It follows the variables its followers
 * (`ShellVariableFollowers`) name: the shell runs again only while something is followed, and only on a change, of one
 * of the startup files it read (Windows: of its registry's environment), never on a clock. Server code only.
 */
export const ShellEnv = shellEnvPlugin.local("env", {
	// 3: no `follow` or `instance`: the followers name their variables themselves.
	version: 3,
	params: {},
	members: {
		read: method(obj({ names: arr(str()) }), map(str())),
	},
});
