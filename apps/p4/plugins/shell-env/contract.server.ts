// The shell environment plugin's contract for server code (`@earendil-works/p4/v1/server/shell-env`): the environment
// variables of the login shell on the server's machine (what a terminal the owner opens has, not the server's own
// `process.env`, which nothing here writes). `ShellEnv` reads some now, and follows the variables server code asks to
// follow, telling each follower (`ShellVariableFollowers`) when one of its variables changes, and when they can't be
// followed any more. Values reach only the server code that asked: never a page, a worker, a log or a trace.

import { arr, type Ctx, map, method, obj, type P4Principal, str, type TableItem } from "@earendil-works/p4/v1";
import { shellEnvPlugin } from "./plugin.ts";

/**
 * Server code following variables: its name (`follower`, one of its plugin's: `<plugin>Plugin.id(short)`, what it
 * passes to `ShellEnv.follow`), what it does when one of them is read with another value than before, or for the
 * first time (`value`: `undefined` while it is not set), and when some of them (`names`) are not followed any more,
 * until the server starts again (a watch failed twice: their changes are not picked up), each with the shell
 * environment object's context.
 */
export type ShellVariableFollower = {
	readonly follower: string;
	changed(name: string, value: string | undefined, ctx: Ctx<P4Principal>): Promise<void>;
	notFollowed(names: readonly string[], ctx: Ctx<P4Principal>): Promise<void>;
};

/** The followers, by name: the first by plugin name keeps a name, a second is reported. */
export const ShellVariableFollowers = shellEnvPlugin.registry<
	readonly ShellVariableFollower[],
	ReadonlyMap<string, TableItem<ShellVariableFollower>>
>("followers", { version: 1 });

/**
 * The login shell's environment on the server's machine, one object for the server. `instance` is new each time the
 * object starts (a reload of the plugin, the server's start): it follows nothing then, so a follower follows again when
 * it changes. `read` runs the shell now for `names` and answers the values of those set (an unset one absent). `follow` sets the variables follower `follower`
 * follows, and no others (none: it stops); its `ShellVariableFollowers` entry is told each one's value at its first
 * read and at every change after. The shell runs again only while something is followed, and only on a change: of one
 * of the startup files it read (Windows: of its registry's environment), never on a clock. When the watch fails and
 * fails again after starting over, every follower is told its variables are not followed (`notFollowed`), and so is a
 * follower following more later, until the server starts again. Server code only.
 */
export const ShellEnv = shellEnvPlugin.local("env", {
	// 2: `instance`.
	version: 2,
	params: {},
	members: {
		instance: str(),
		read: method(obj({ names: arr(str()) }), map(str())),
		follow: method(obj({ follower: str(), names: arr(str()) })),
	},
});
