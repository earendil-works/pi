// The addresses a Pi's server may listen on, written once for every reader: `pi.json`'s schema, the command's
// `--host`, a running server's status as the command reads it, the test runner's check of a launched command line.
// Without imports, so the runner's script and the config's modules take it alike.

/** The addresses a Pi's server may listen on: loopback alone (the default), or every IPv4 interface. */
export const LISTEN_HOSTS = ["127.0.0.1", "0.0.0.0"] as const;

/** One of `LISTEN_HOSTS`. */
export type ListenHost = (typeof LISTEN_HOSTS)[number];

/** Whether `value` is one of `LISTEN_HOSTS`. */
export function isListenHost(value: unknown): value is ListenHost {
	return (LISTEN_HOSTS as readonly unknown[]).includes(value);
}
