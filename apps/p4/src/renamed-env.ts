// The environment variables people set, by their names before the rename to Pi Roam: no longer read, each still set
// says so once at the server's start (`bin.ts`), naming the variable that took its place. Only whether one is set is
// asked, never its value.

/** Each old name and the name read in its place. */
const RENAMED = [
	["P4_RADIUS_GATEWAY", "PI_ROAM_RADIUS_GATEWAY"],
	["P4_RADIUS_SHELL", "PI_ROAM_RADIUS_SHELL"],
	["P4_MODEL_CATALOG", "PI_ROAM_MODEL_CATALOG"],
	["P4_LOCAL_PI_ENV", "PI_ROAM_LOCAL_PI_ENV"],
	["P4_PI_ENV_DAEMONS", "PI_ROAM_PI_ENV_DAEMONS"],
] as const;

/** A warning line for each old name set in `env`, in `RENAMED`'s order. */
export function renamedEnvWarnings(env: NodeJS.ProcessEnv): string[] {
	return RENAMED.filter(([old]) => Object.hasOwn(env, old)).map(
		([old, now]) => `pi-roam: ${old} is no longer read; set ${now}`,
	);
}
