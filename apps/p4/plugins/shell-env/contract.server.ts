// The shell environment plugin's contract for server code (`@earendil-works/p4/v1/server/shell-env`), with the one
// runner of programs (`runProgram`) server code that reads what a program prints uses.
// The variables are the login shell's on the server's machine (what a terminal the owner opens has), not the server's
// own `process.env`, which nothing here writes. Values reach only the server code that asked: never a page, a worker,
// a log or a trace.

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

export { type ProgramOptions, type ProgramOutput, type ProgramTexts, runProgram } from "./run-program.ts";

/**
 * Server code following variables: its name (`follower`, one of its plugin's: `<plugin>Plugin.id(short)`), the
 * variables it follows (`names`, live: the shell environment plugin follows the union of every follower's), what it
 * does when one of them is read with another value than before, or for the first time (`value`: `undefined` while it
 * is not set), and which of them are not followed now (`notFollowed`, replacing what it was told before: all of them,
 * or none when every one is). The producer says when values can't be trusted; a follower never infers it. A follower
 * is told `notFollowed` when it starts following (none, or all of them while the login shell can't be read); with all
 * of them at every failed read while watched, after which every value is told again at the next read that succeeds and
 * then `notFollowed` with none; and with all of them when the watch stopped (failed twice), after which nothing is
 * picked up until the shell environment object starts again (a reload of the plugin, the server's start). A follower
 * added or replaced in the registry (its plugin reloaded) is a new one: it is told every value already read of its
 * names, but none after a failed read or a stop (it is told they are not followed instead, until a fresh read
 * succeeded), and the one it replaced nothing more. Each call has the shell environment object's context.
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
