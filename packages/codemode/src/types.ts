import type { CodemodeDuring } from "./deprecated.ts";
import type { CodemodeWasmModule } from "./wasm.ts";

export interface CodemodeToolContext {
	/**
	 * Aborted when the script finishes (including unawaited calls), the
	 * execution times out, the caller aborts, or the sandbox is closed.
	 */
	signal: AbortSignal;
}

/** A JSON Schema document. Only used to render declarations; values are not validated against it. */
export type CodemodeJsonSchema = { [key: string]: unknown } | boolean;

export interface CodemodeTool {
	/**
	 * The script calls tools as `tools.<id>(args)`, where `<id>` is the name with characters that
	 * are not valid in identifiers replaced by `_` (see `toCodemodeIdentifier`), and also as
	 * `tools["<name>"](args)`. Globals are called as `<name>(args)` and must be identifiers, or
	 * `<namespace>.<member>`, which groups them into a frozen namespace object.
	 */
	name: string;
	/** Shown as a doc comment in {@link renderDeclarations}, and listed in `ALL_TOOLS` for tools. */
	description?: string;
	/** Schema of the single argument. Rendered as the parameter type; `unknown` when omitted. */
	inputSchema?: CodemodeJsonSchema;
	/** Schema of the resolved value. Rendered as the promise type; `unknown` when omitted. */
	outputSchema?: CodemodeJsonSchema;
	/** Globals only: `execute` receives all call arguments as an array instead of the first one. */
	spread?: boolean;
	/**
	 * Globals only: TypeScript parameter list and return type for {@link renderDeclarations}, for
	 * example `(type: string, id?: string): Promise<Model[]>`. Replaces the rendering from the schemas.
	 */
	signature?: string;
	/**
	 * `args` is whatever the script passed, after a JSON round trip. The return
	 * value must be JSON-serializable; a thrown error surfaces in the script as
	 * an `Error` with the same message.
	 */
	execute(args: unknown, context: CodemodeToolContext): Promise<unknown> | unknown;
}

/**
 * One item of the script's output, in the order the script produced it: `text()` and `console.*`
 * produce text items, with `console: true` for `console.*`, and `image()` image items. `data` is base64.
 */
export type CodemodeOutputItem =
	| { type: "text"; text: string; console?: true }
	| { type: "image"; data: string; mimeType: string };

export type CodemodeCallStatus = "ok" | "error" | "cancelled";

export interface CodemodeCall {
	name: string;
	/** The specifier of the module the tool came from, for a tool the script imported. */
	module?: string;
	status: CodemodeCallStatus;
	durationMs: number;
}

export type CodemodeErrorKind =
	/** The script threw or failed to parse. `name` and `stack` come from the script's error. */
	| "script"
	/**
	 * The overall deadline expired, or the script used up its CPU budget. The execution ended; a remote VM may
	 * still be computing.
	 */
	| "timeout"
	/** The caller's signal fired or the sandbox was closed. The execution ended and the VM was asked to stop. */
	| "aborted"
	/**
	 * The VM or its transport failed outside the script's control (for example a wasm trap, a module
	 * that does not load, or a remote sandbox that failed).
	 */
	| "sandbox";

export interface CodemodeError {
	kind: CodemodeErrorKind;
	name?: string;
	message: string;
	stack?: string;
}

/** Keys the script changed with `store()`. Only successful executions report writes. */
export interface CodemodeStoreWrites {
	set: Record<string, unknown>;
	/** Keys stored as `undefined`. */
	delete: string[];
}

/** `output` is kept for failed executions too, up to the failure. `exit()` completes with `value: undefined`. */
export type CodemodeResult =
	| {
			ok: true;
			value: unknown;
			output: CodemodeOutputItem[];
			calls: CodemodeCall[];
			storeWrites: CodemodeStoreWrites;
			/** @deprecated With `start()`: the result it was processing when the script ended. */
			during?: CodemodeDuring;
	  }
	| {
			ok: false;
			error: CodemodeError;
			output: CodemodeOutputItem[];
			calls: CodemodeCall[];
			/** @deprecated With `start()`: the result it was processing when the script ended. */
			during?: CodemodeDuring;
	  };

/**
 * Tools a script imports instead of calling them on `tools`: `import { search_issues } from "@mcp/github"`, or
 * `import * as gh from "@mcp/github"`. Export names follow `tools`' identifiers (`toCodemodeIdentifier`; the first tool
 * of a name wins).
 */
export interface CodemodeModule {
	/** What scripts import: not empty, not `tools` or another built-in global, not a global or its namespace. */
	specifier: string;
	/** Shown as a doc comment of the module in {@link renderDeclarations}. */
	description?: string;
	/** Tool names are unique within a module; they may repeat those of other modules and of `tools`. */
	tools: CodemodeTool[];
}

/** Options every sandbox accepts, wherever its VM runs. */
export interface CodemodeSandboxBaseOptions {
	/** Tools on `tools.<name>`, listed in `ALL_TOOLS`. */
	tools?: CodemodeTool[];
	/** Tools a script imports from a module: not on `tools`, not in `ALL_TOOLS`. Specifiers are unique. */
	modules?: CodemodeModule[];
	/**
	 * Functions exposed as top-level identifiers instead of on `tools`, for host helpers such as
	 * attaching an image to the result. They behave like tools (JSON round trip, promise result)
	 * but are not recorded in `result.calls`. Names must be identifiers and may not shadow the
	 * built-in globals (`tools`, `ALL_TOOLS`, `console`, `text`, `image`, `exit`, `store`, `load`).
	 */
	globals?: CodemodeTool[];
	/**
	 * Overall deadline per execution, including time spent in tools. `Infinity` disables the
	 * deadline; the execution then only ends when the script settles or is aborted.
	 * Default: 300000.
	 */
	timeoutMs?: number;
	/**
	 * Maximum memory the VM may allocate. Past it the script fails with `InternalError: out of memory`.
	 * Default: no limit beyond wasm32's 4 GiB address space.
	 */
	memoryLimitBytes?: number;
	/**
	 * Ends the error for a read of a tool that does not exist, for example "ALL_TOOLS lists every tool; searchTools(query)
	 * finds tools by topic." where `searchTools` is a global. Default: "ALL_TOOLS lists every tool."
	 */
	missingToolHint?: string;
	/**
	 * The CPU budget of one execution or run: the VM's work it may do before it is interrupted, in units of about 1/50000
	 * s of computing (100000, `DEFAULT_INTERRUPT_BUDGET`, is about 2 s on a current laptop). Only computing counts, not
	 * waiting on tools, and a saved run carries what it used. It counts work, not time, so the same script stops at the
	 * same point on a loaded machine. Past it the script fails with `kind: "timeout"`. The only limit on a script that
	 * computes where the clock stands still while code runs (Cloudflare). Default: none for `CodemodeSandbox`, 100000
	 * for `InlineCodemodeSandbox`, the remote's for `RemoteCodemodeSandbox`.
	 */
	interruptBudget?: number;
}

/** Options of `InlineCodemodeSandbox`, which runs each VM on the calling thread. */
export interface InlineCodemodeSandboxOptions extends CodemodeSandboxBaseOptions {
	/**
	 * The compiled djs module. Default: `loadCodemodeWasm()`, djs's own module, which also works where the host is
	 * bundled. Pass one to load it from elsewhere, `loadCodemodeWasm(<path or URL>)`.
	 */
	wasm?: CodemodeWasmModule | Promise<CodemodeWasmModule>;
}

/** Options of `CodemodeSandbox`, which runs each VM in a worker thread of its own. */
export interface CodemodeSandboxOptions extends InlineCodemodeSandboxOptions {
	/**
	 * Worker entry that imports `@earendil-works/pi-codemode/worker`. Default: this package's own worker file. Pass it
	 * when this package is bundled, since the default is resolved relative to the module that creates the sandbox. Bun
	 * compiled executables require the relative string specifier of an embedded build entrypoint; other hosts usually
	 * use a URL.
	 */
	workerUrl?: string | URL;
	/**
	 * Synchronously reserves capacity immediately before creating each worker, after loading wasm. Throw to deny
	 * admission without starting a worker. Return a release callback, called once if worker construction fails or when
	 * the worker actually exits, not when the result settles. The release callback must not throw. Reservations can be
	 * shared across sandbox instances.
	 */
	acquireWorker?(): () => void;
	/**
	 * Called once for each worker a run starts. `exited` resolves when that worker actually exits, which may be after
	 * the result and close() settle: on Bun a long built-in can delay termination. Use it to keep the worker counted
	 * against host concurrency limits until it exits. A thrown callback error fails the run's start and terminates the
	 * worker.
	 */
	onWorkerStarted?(exited: Promise<void>): void;
}

/**
 * A call's answer. A rejection becomes an `Error` with `message` in the script, carrying the own properties of
 * `properties` (JSON values; `name`, `message`, and `stack` are ignored), for example `{ structuredOutput }`.
 */
export type CodemodeOutcome =
	| { ok: true; value: unknown }
	| { ok: false; message: string; properties?: Record<string, unknown> };

export interface CodemodeExecuteOptions {
	signal?: AbortSignal;
	/** Overrides the sandbox default for this execution. */
	timeoutMs?: number;
	/**
	 * Values the script reads with `load(key)`. Must be JSON-serializable. The script's own
	 * `store()` calls come back as `result.storeWrites`; persisting them is up to the caller.
	 */
	store?: Readonly<Record<string, unknown>>;
}
