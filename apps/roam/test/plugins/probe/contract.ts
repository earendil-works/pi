// The probe's contracts: what the tests drive a session's worker with (`Probe`), and the answers the agents probe
// serves as `SessionAccess` (`ProbeAgents`), which the route to session workers holds before it admits a caller (the
// sessions plugin serves `SessionAccess` in a Pi; a test loads the agents probe in its place).

import { arr, bool, CallerKey, method, num, obj, queries, Session, SessionId, str } from "@earendil-works/pi-roam/v1";
import { probePlugin } from "./plugin.ts";

/** What pi-ai's late loads answer on a host (`late-loads.ts`). */
const LateLoads = obj({ oauth: str(), bedrock: str() });

/** The probe on a session's worker, for whoever the route let reach that worker. */
export const Probe = probePlugin.remote("probe", {
	version: 1,
	params: { session: SessionId },
	hostAddress: ({ session }) => Session({ session }),
	state: { pid: num() },
	methods: {
		/** Sets the probe's `WorkerBusy` count. */
		busy: method(num()),
		/** Exits the worker with code 1. */
		crash: method(),
		/**
		 * Closes the worker's IPC channel, as its heartbeat does once the server stays silent past it: the worker closes
		 * and exits 0, unasked. Its answer may be lost to that close.
		 */
		unlink: method(),
		/**
		 * Leaves a process of a group of its own holding the worker's IPC channel (as a tool's process may), answers its
		 * pid, then exits the worker with code 1: the worker's exit comes before its channel's close.
		 */
		vanish: method(obj({}), num()),
		/** Switches the session store's outbox, as the backup plugin does (`store.setOutbox`). */
		outbox: method(bool()),
		/**
		 * Fits a 2x1 PNG into 1x1 with the worker's image processor, then answers the size it was fitted to (0x0 for
		 * none) and whether a forced full collection followed within 10 s (the worker's `gc()` once the processor
		 * dropped the image's instance, a second after it).
		 */
		collectsAfterImage: method(obj({}), obj({ width: num(), height: num(), collected: bool() })),
		/**
		 * Runs `code` as a code-mode script in a worker thread started from the worker's `WorkerRuntime.codemode` (the
		 * release's shipped entry), its VM on the QuickJS wasm pi-codemode finds from the bundle; answers whether it
		 * completed and its value or error, as text.
		 */
		script: method(obj({ code: str() }), obj({ ok: bool(), text: str() })),
		/**
		 * Where Node keeps this worker's compiled code (`module.getCompileCacheDir`), and what `NODE_COMPILE_CACHE` is for
		 * a command the worker runs with its own environment, as every tool does (empty: not set); `scripts`: the entry of
		 * its script threads (`WorkerRuntime.codemode`), decoded.
		 */
		compileCache: method(obj({}), obj({ worker: str(), command: str(), scripts: str() })),
		/** pi-ai's late loads on the worker (`late-loads.ts`): Anthropic's OAuth flow's first question, Bedrock's payload. */
		lateLoads: method(obj({}), LateLoads),
	},
});

/** What Anthropic's OAuth sign-in of `late-loads.ts` answers once it asked its first question: its flow loaded. */
export const ASKED = "probe: the Anthropic sign-in asked";

/** The error a Bedrock request of `late-loads.ts` ends with once its payload is made: its request code loaded. */
export const PAYLOAD_MADE = "probe: the Bedrock payload is made";

/** Who the probe lets in on a session's agent thing (server code only): what `SessionAccess` answers, by caller. */
export const ProbeAgents = probePlugin.local("agents", {
	version: 1,
	params: {},
	members: {
		/** The ticks a caller (`callerKey`) holds on a session's agent thing: no row, not let in. */
		answers: queries(obj({ ticks: arr(str()) }), { one: obj({ session: SessionId, callerKey: CallerKey }) }),
		/** Lets `caller` in on session `session`'s agent thing with `ticks`. */
		letIn: method(obj({ session: SessionId, callerKey: CallerKey, ticks: arr(str()) })),
		/** Takes `caller` out again: `SessionAccess` answers `null`. */
		shut: method(obj({ session: SessionId, callerKey: CallerKey })),
	},
});
