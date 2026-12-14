// The people's sign-ins (`CredentialSignIns`, one object per person; p3's `sign-in.ts` keyed by flow): a person's page
// starts a sign-in of a flow (`CredentialFlows`; for a thing, when the flow signs in for one: an MCP server), the flow
// runs here on the server, asks its questions and tells its steps through the person's attempt (its texts in the
// person's words where pi-ai's table has them, `pi-ai-texts.ts`), and a finished one's credential waits in the person's
// object, in memory, for the make or sign-in again that adopts it (`adopt`, bound to the person who started it, usable
// once): one running at a time per person, a finished one dropped by the next start, a cancel, its time running out, or
// the object's end (a reload, the person's last page gone a while). Server code holds a credential the same way for a
// model provider it makes (`hold`), perhaps with its source (an environment variable its key follows: the login
// import's). `CredentialSignIn` forwards a person's page to their own object, for a sign-in for no thing (one for a
// thing starts through it), with the origin Chord admitted the page's link from (`ctx.admittedOrigin`; an MCP server's
// `startSignIn` passes its own): its flow's interaction catches the browser's redirect there (`redirect-catcher.ts`). A
// flow its plugin replaced or removed (a reload) interrupts the attempt running it, so the old code's work (a listener)
// stops, and drops its unadopted result.

import {
	type Admission,
	type AdmitSelf,
	type AuthEvent,
	type AuthPrompt,
	allow,
	BACKGROUND_CONTEXT,
	type Ctx,
	constant,
	deny,
	type FacetHost,
	invalid,
	type JsonValue,
	type P4Principal,
	reportError,
	sleep,
	type ThingId,
	untilAborted,
	uuidv7,
	type Watchable,
} from "@earendil-works/p4/v1";
import { ModelsError } from "@earendil-works/p4/v1/server";
import {
	type CredentialFlow,
	CredentialFlows,
	type CredentialInteraction,
	CredentialSignIns,
	type OAuthReturnHandler,
} from "./contract.server.ts";
import {
	type Attempt,
	type AttemptId,
	type Chose,
	CredentialSignIn,
	type Failure,
	type FlowName,
	type LoginSource,
	type Notice,
	type Prompt,
	type PromptId,
	type SignInWay,
} from "./contract.ts";
import { messages } from "./messages.ts";
import {
	known,
	noteOf,
	optionOf,
	type Pasted,
	pastedOf,
	piAiFailure,
	placeholderOf,
	questionOf,
} from "./pi-ai-texts.ts";
import { redirectCatcher } from "./redirect-catcher.ts";

/** How long a sign-in may take before it ends. */
const DEADLINE_MS = 10 * 60_000;

/**
 * How long a finished sign-in's credential waits for its make, and how long a person's object outlives their last
 * page (a phone's page loses its socket while its person is at the provider's page).
 */
const KEPT_MS = 15 * 60_000;

/** How long a new start waits for the flow it replaces to end (a provider's flow may ignore its abort). */
const REPLACE_MS = 5_000;

/**
 * A finished sign-in's credential, waiting, with its flow and thing, where it comes from (none: used as stored), and
 * the timer that drops it.
 */
type Held = {
	readonly flow: FlowName;
	readonly thing: ThingId | null;
	readonly credential: JsonValue;
	readonly source?: LoginSource;
	/** The exact flow that produced this credential. A server-supplied hold did not run a flow. */
	readonly implementation?: CredentialFlow;
	readonly timer: ReturnType<typeof setTimeout>;
};

/** Serves `CredentialSignIns` and `CredentialSignIn` on `host`. */
export function serveCredentialSignIns(host: FacetHost<P4Principal>, returns: OAuthReturnHandler): void {
	// One object per person (its params): what it holds is theirs alone.
	host.serve(
		CredentialSignIns,
		(_params, self) => {
			const flows = self.registry(CredentialFlows);
			const attempt = self.writable<Attempt | null>(null);
			const held = new Map<AttemptId, Held>();
			// Start, cancel and adopt are serialized. The queue does not retain adoption results (credentials).
			let last = Promise.resolve();
			const move = <T>(fn: () => Promise<T>): Promise<T> => {
				const run = last.then(fn);
				last = run.then(
					() => undefined,
					() => undefined,
				);
				return run;
			};
			let current: Running | undefined;
			/** Set as the object ends, before its flows abort: nothing is shown after its state ended. */
			let closed = false;
			const lifetime = new AbortController();
			/** The object's own context while it is live: what a flow runs under, after `start` answered. */
			const live = Promise.withResolvers<Ctx<P4Principal>>();
			self.onLive(async (ctx) => {
				live.resolve(ctx);
				await untilAborted(ctx).finally(() => {
					closed = true;
					lifetime.abort();
					for (const { timer } of held.values()) clearTimeout(timer);
					held.clear();
				});
			});
			const show = (next: Attempt | null) => {
				if (!closed) attempt.set(next);
			};
			const drop = (id: AttemptId, replacement: Attempt | null = null) => {
				clearTimeout(held.get(id)?.timer);
				held.delete(id);
				if (attempt.value?.attempt === id) show(replacement);
			};
			const keep = (id: AttemptId, result: Omit<Held, "timer">) => {
				held.set(id, { ...result, timer: setTimeout(() => drop(id), KEPT_MS) });
			};
			const withdraw = (id: AttemptId) => {
				const shown = attempt.value;
				const stopped =
					shown?.attempt === id && shown.status === "done"
						? { ...shown, status: "ended" as const, failure: ENDED.stopped }
						: null;
				drop(id, stopped);
			};
			// A replaced or removed flow stops its running attempt and can no longer supply a held credential.
			self.on(flows, ({ value }) => {
				const running = current;
				if (running !== undefined && value.get(running.flow.flow)?.value !== running.flow) running.interrupt();
				for (const [id, { flow, implementation }] of held) {
					if (implementation !== undefined && value.get(flow)?.value !== implementation) withdraw(id);
				}
			});
			const methodOf = (name: FlowName, method: string) => {
				const flow = flows.value.get(name)?.value;
				if (flow === undefined || !flow.methods.some((offered) => offered.method === method)) {
					throw invalid("args", `auth: ${name} offers no sign-in by ${method}`);
				}
				return flow;
			};
			/** Ends the current flow, and drops the credential the person's last sign-in left waiting. */
			const replace = async () => {
				const previous = current;
				previous?.end();
				if (previous !== undefined) await Promise.race([previous.done, sleep(REPLACE_MS, BACKGROUND_CONTEXT)]);
				const shown = attempt.value;
				if (shown !== null) drop(shown.attempt);
			};
			return {
				attempt: self.derive([attempt], ([value]) => value),
				start: ({ flow: name, method, way = BY_DEFAULT, thing, browserOrigin }, ctx) =>
					move(async () => {
						const checkStart = () => {
							ctx.abortSignal?.throwIfAborted();
							lifetime.signal.throwIfAborted();
							return methodOf(name, method);
						};
						checkStart();
						await replace();
						// A start may lose its caller or its requested flow while waiting its turn or for the old attempt.
						const flow = checkStart();
						// A new attempt's id, made here.
						const running = new Running(uuidv7() as AttemptId, flow, way, lifetime.signal);
						current = running;
						const base = { attempt: running.attempt, flow: name, method, thing: thing ?? null };
						let state: Attempt = { status: "working", ...base, chose: null, prompt: null, notices: [] };
						const update = (next: Attempt) => {
							state = next;
							if (current === running) show(next);
						};
						const ask = (prompt: Prompt | null) => {
							if (state.status === "working") update({ ...state, prompt });
						};
						// The addresses' instructions the flow told: what it asked to paste, for its failures' words.
						const instructions: string[] = [];
						update(state);
						running.done = (async () => {
							const ctx = await live.promise;
							try {
								const options = {
									method,
									thing: base.thing,
									...(browserOrigin === undefined ? {} : { browserOrigin }),
								};
								const credential = await signIn(flow, options, running, returns, ctx, {
									prompt: ask,
									answered: () => ask(null),
									chose: (chose) => update({ ...state, chose }),
									notice: (event) => {
										if (event.type === "auth_url" && event.instructions !== undefined) {
											instructions.push(event.instructions);
										}
										const notice = noticeOf(event);
										if (notice !== undefined) update({ ...state, notices: [...state.notices, notice] });
									},
								});
								// A flow ended meanwhile or replaced by a reload keeps nothing.
								if (flows.value.get(name)?.value !== flow) running.interrupt();
								running.signal.throwIfAborted();
								keep(running.attempt, { flow: name, thing: base.thing, credential, implementation: flow });
								update({ status: "done", ...base, chose: state.chose, notices: state.notices });
							} catch (error) {
								const why = running.why();
								// Replaced or cancelled: nothing of it is shown any more (the next start or the cancel drops it).
								if (why === "ended") return;
								if (why === "failed") reportError(`auth: a sign-in of ${name} failed`, nameOf(error), ctx);
								const failure = why === "failed" ? failureOf(error, flow, pastedOf(instructions)) : ENDED[why];
								update({ status: "ended", ...base, chose: state.chose, failure, notices: state.notices });
							} finally {
								running.close();
								if (current === running) current = undefined;
							}
						})();
						return running.attempt;
					}),
				answer: async ({ prompt, value }) => {
					if (current === undefined) throw invalid("args", "auth: no sign-in is running");
					current.answer(prompt, value);
					return null;
				},
				cancel: ({ attempt: id }) =>
					move(async () => {
						if (current?.attempt === id) {
							// Ended at once, not waited for: a flow that ignores its abort holds up no later move, and its late
							// outcome changes nothing (its signal is aborted and it is no longer the current one).
							current.end();
							current = undefined;
						}
						drop(id);
						return null;
					}),
				adopt: ({ attempt: id, flow, thing }) =>
					move(async () => {
						let found = held.get(id);
						if (
							found?.implementation !== undefined &&
							flows.value.get(found.flow)?.value !== found.implementation
						) {
							withdraw(id);
							found = undefined;
						}
						const other =
							found !== undefined &&
							((flow !== undefined && found.flow !== flow) || (thing !== undefined && found.thing !== thing));
						if (found === undefined || other) {
							throw invalid("args", "auth: no such sign-in of this person (used or expired)", {
								message: messages.message("noAttempt"),
							});
						}
						drop(id);
						const { source } = found;
						return {
							flow: found.flow,
							thing: found.thing,
							credential: found.credential,
							...(source === undefined ? {} : { source }),
						};
					}),
				hold: async ({ flow, credential, source }) => {
					// A held credential's attempt id, made here.
					const id = uuidv7() as AttemptId;
					// Server code hands a flow's credential: JSON.
					keep(id, {
						flow,
						thing: null,
						credential: credential as JsonValue,
						...(source === undefined ? {} : { source }),
					});
					return id;
				},
			};
		},
		{ linger: KEPT_MS, untraced: true },
	);

	host.serve(
		CredentialSignIn,
		(_params, principal, _admitted, self) => {
			// Admitted only for a person (`admitPerson`): the principal is one.
			const { person } = principal as Extract<P4Principal, { kind: "person" }>;
			const own = self.get(CredentialSignIns, { person });
			const flows = self.registry(CredentialFlows);
			return {
				flows: self.derive([flows], ([offered]) => choices([...offered.values()].map(({ value }) => value))),
				attempt: own.attempt,
				// The page's origin is Chord's admission of its link, never the page's input.
				start: (args, ctx) => {
					const { admittedOrigin } = ctx;
					return own.start(
						{ ...args, ...(admittedOrigin === undefined ? {} : { browserOrigin: admittedOrigin }) },
						ctx,
					);
				},
				answer: (args, ctx) => own.answer(args, ctx),
				cancel: (args, ctx) => own.cancel(args, ctx),
			};
		},
		{ admit: admitPerson },
	);
}

/** Any person; nobody else signs in on a page. */
const PERSON: Admission<Record<never, never>> = allow({});
const NOT_A_PERSON = deny("auth: only a person signs in here", messages.message("noAttempt"));

/** Admits any person principal (an attempt alone makes nothing: Make is checked at the make). */
function admitPerson(_params: object, principal: P4Principal, _self: AdmitSelf): Watchable<Admission<object>> {
	return constant(principal.kind === "person" ? PERSON : NOT_A_PERSON);
}

/** What a flow tells its attempt: a question open, then answered; its choice of way as answered; a step, as it told it. */
type Reports = {
	readonly prompt: (prompt: Prompt) => void;
	readonly answered: () => void;
	readonly chose: (chose: Chose) => void;
	readonly notice: (event: AuthEvent) => void;
};

/** A start that names no way: the flow's choice of way answered by its default. */
const BY_DEFAULT: SignInWay = { kind: "default" };

/** Why a flow ended: replaced or cancelled, or (a message key, as the person reads it) the rest. */
type Ending = "ended" | "failed" | "expired" | "stopped";

/** An attempt that ran out of time or was interrupted, as the person reads it: Try again asks the way again. */
const ENDED = {
	expired: { said: known("expired"), retry: "choose" },
	stopped: { said: known("stopped"), retry: "choose" },
} as const satisfies Record<Exclude<Ending, "ended" | "failed">, Failure>;

/** One running sign-in: its deadline, how it ends and why, and its open question. */
class Running {
	readonly attempt: AttemptId;
	/** The flow it runs: one its plugin replaced or removed interrupts it (`interrupt`). */
	readonly flow: CredentialFlow;
	/** How its start answers the flow's choice of way. */
	readonly way: SignInWay;
	readonly signal: AbortSignal;
	done: Promise<void> = Promise.resolve();
	readonly #lifetime: AbortSignal;
	readonly #controller = new AbortController();
	readonly #deadline: ReturnType<typeof setTimeout>;
	#expired = false;
	#ended = false;
	#interrupted = false;
	#question: { readonly prompt: Prompt; readonly resolve: (value: string) => void } | undefined;

	constructor(attempt: AttemptId, flow: CredentialFlow, way: SignInWay, lifetime: AbortSignal) {
		this.attempt = attempt;
		this.flow = flow;
		this.way = way;
		this.#lifetime = lifetime;
		this.signal = AbortSignal.any([lifetime, this.#controller.signal]);
		this.#deadline = setTimeout(() => {
			this.#expired = true;
			this.#controller.abort();
		}, DEADLINE_MS);
		// A provider's flow may ignore its abort and never end: its deadline goes with the abort, not with the flow.
		this.signal.addEventListener("abort", () => clearTimeout(this.#deadline), { once: true });
	}

	/** Ends the flow (replaced or cancelled: nothing of it is shown any more). */
	end(): void {
		this.#ended = true;
		this.#controller.abort();
	}

	/** Ends the flow as interrupted (its code went: what it opened, a listener, closes with it). */
	interrupt(): void {
		this.#interrupted = true;
		this.#controller.abort();
	}

	/**
	 * Asks `input`; resolves with the person's answer, rejects when the flow or the prompt ends first. A choice of way
	 * the start's `way` answers is answered at once, never asked; either answer is told (`reports.chose`).
	 */
	ask(input: AuthPrompt, reports: Reports): Promise<string> {
		const signal = input.signal === undefined ? this.signal : AbortSignal.any([this.signal, input.signal]);
		const prompt = promptOf(input);
		const own = prompt.type === "select" ? answerOf(prompt, this.way) : undefined;
		if (prompt.type === "select" && own !== undefined) {
			if (signal.aborted) return Promise.reject(signal.reason);
			reports.chose(choseOf(prompt, own));
			return Promise.resolve(own);
		}
		return new Promise<string>((resolve, reject) => {
			if (signal.aborted) return reject(signal.reason);
			const abort = () => {
				reject(signal.reason);
				if (this.#question?.prompt !== prompt) return;
				this.#question = undefined;
				reports.answered();
			};
			signal.addEventListener("abort", abort, { once: true });
			this.#question = {
				prompt,
				resolve: (value) => {
					signal.removeEventListener("abort", abort);
					this.#question = undefined;
					if (prompt.type === "select") reports.chose(choseOf(prompt, value));
					reports.answered();
					resolve(value);
				},
			};
			reports.prompt(prompt);
		});
	}

	/** Answers the open question `prompt` (a select only with one of its options). */
	answer(prompt: PromptId, value: string): void {
		const question = this.#question;
		if (question === undefined || question.prompt.prompt !== prompt) {
			throw invalid("args", "auth: that question is no longer asked");
		}
		if (question.prompt.type === "select" && !question.prompt.options.some(({ option }) => option === value)) {
			throw invalid("args", "auth: pick one of the options");
		}
		question.resolve(value);
	}

	/** Why the flow ended: replaced or cancelled, its deadline, the object's end, or the flow failing. */
	why(): Ending {
		if (this.#ended) return "ended";
		if (this.#expired) return "expired";
		return this.#lifetime.aborted || this.#interrupted ? "stopped" : "failed";
	}

	/** Withdraws what the flow left open (a manual-code question raced by a callback that won) and its deadline. */
	close(): void {
		clearTimeout(this.#deadline);
		this.#controller.abort();
	}
}

/**
 * What the person reads of a flow that failed with `error`, after it asked to paste what `pasted` says: a flow's own
 * words (`failures: "own"`) as they are (`failed` for none); pi-ai's (the default) in the person's words, only as far
 * as `publicText` passes them, never a body a provider's server answered (it may hold tokens).
 */
function failureOf(error: unknown, flow: CredentialFlow, pasted: Pasted): Failure {
	// A thrown value: a flow's `Error`, a request's, or anything a dependency throws.
	const why = error instanceof Error ? error.message.trim() : "";
	if (flow.failures !== "own") return piAiFailure(why, pasted);
	return { said: why === "" ? known("failed") : { kind: "theirs", text: why }, retry: "choose" };
}

/**
 * Runs `flow` by `options` for `running`, its questions and steps told through `reports`, the browser's redirect caught
 * through `returns` when the attempt knows the browser's origin: its credential.
 */
function signIn(
	flow: CredentialFlow,
	options: Parameters<CredentialFlow["run"]>[1],
	running: Running,
	returns: OAuthReturnHandler,
	ctx: Ctx<P4Principal>,
	reports: Reports,
): Promise<JsonValue> {
	const { browserOrigin } = options;
	const interaction: CredentialInteraction = {
		signal: running.signal,
		prompt: (prompt: AuthPrompt) => running.ask(prompt, reports),
		notify: (event: AuthEvent) => {
			if (!running.signal.aborted) reports.notice(event);
		},
		catchRedirect: browserOrigin === undefined ? undefined : redirectCatcher(browserOrigin, returns, running.signal),
	};
	return flow.run(interaction, options, ctx);
}

/** The flows people may start, with how, in flow order; those with no method left out. */
function choices(flows: readonly CredentialFlow[]) {
	return flows
		.filter(({ methods }) => methods.length > 0)
		.map(({ flow, methods }) => ({
			flow,
			methods: methods.map(({ method, label, browser }) => ({ method, label, ...(browser && { browser }) })),
		}));
}

/**
 * A flow's question as the contract carries it: an id, its texts said (`pi-ai-texts.ts`), the placeholder only where
 * it is an example the person reads, a pasted code's address to go back to (its placeholder, where that is an address),
 * without its signal, absent fields left out.
 */
function promptOf(input: AuthPrompt): Prompt {
	// The question's id, made here.
	const prompt = uuidv7() as PromptId;
	const said = questionOf(input.message);
	if (input.type === "select") {
		return {
			prompt,
			type: "select",
			said,
			options: input.options.map(({ id: option, label, description }) => ({
				option,
				label: optionOf(label),
				...(description === undefined ? {} : { description }),
			})),
			...(input.default === undefined ? {} : { default: input.default }),
		};
	}
	const placeholder = placeholderOf(input.message, input.placeholder);
	const asked = { prompt, said, ...(placeholder === undefined ? {} : { placeholder }) };
	if (input.type !== "manual_code") return { ...asked, type: input.type };
	const returnTo = input.placeholder !== undefined && URL.canParse(input.placeholder) ? input.placeholder : undefined;
	return { ...asked, type: "manual_code", ...(returnTo === undefined ? {} : { returnTo }) };
}

/** What `way` answers choice `choice` with: its default, the option asked for where it offers it; none to ask. */
function answerOf(choice: Extract<Prompt, { readonly type: "select" }>, way: SignInWay): string | undefined {
	if (way.kind === "ask") return undefined;
	if (way.kind === "option" && choice.options.some(({ option }) => option === way.option)) return way.option;
	return choice.default;
}

/** Choice `choice` answered with `option`: the option, the choice's default, its other options. */
function choseOf(choice: Extract<Prompt, { readonly type: "select" }>, option: string): Chose {
	return {
		option,
		...(choice.default === undefined ? {} : { default: choice.default }),
		others: choice.options
			.filter((offered) => offered.option !== option)
			.map(({ option: other, label }) => ({ option: other, label })),
	};
}

/**
 * A flow's step as the contract carries it, its texts said (`pi-ai-texts.ts`), absent fields left out; none for a note
 * that only repeats the step above it, or an address's instructions (the question asks what they say).
 */
function noticeOf(event: AuthEvent): Notice | undefined {
	switch (event.type) {
		case "info": {
			const said = noteOf(event.message);
			if (said === "hidden") return undefined;
			const links = event.links?.map(({ url, label }) => ({ url, ...(label === undefined ? {} : { label }) }));
			return { type: "info", said, ...(links === undefined ? {} : { links }) };
		}
		case "auth_url":
			return { type: "auth_url", url: event.url };
		case "device_code":
			return {
				type: "device_code",
				userCode: event.userCode,
				verificationUri: event.verificationUri,
				...(event.intervalSeconds === undefined ? {} : { intervalSeconds: event.intervalSeconds }),
				...(event.expiresInSeconds === undefined ? {} : { expiresInSeconds: event.expiresInSeconds }),
			};
		case "progress": {
			const said = noteOf(event.message);
			return said === "hidden" ? undefined : { type: "progress", said };
		}
	}
}

/** pi-ai's `ModelsError` codes: fixed texts, the only part of a thrown value that is logged. */
const CODES: ReadonlySet<unknown> = new Set([
	"model_source",
	"model_validation",
	"provider",
	"stream",
	"auth",
	"oauth",
]);

/**
 * A thrown value as the log may name it: pi-ai's `ModelsError` by its code, anything else as an error. A provider's
 * error (its name, its text) may carry what its server answered, access or refresh tokens among it, and its fields may throw.
 */
function nameOf(error: unknown): string {
	try {
		if (error instanceof ModelsError && CODES.has(error.code)) return `ModelsError(${error.code})`;
	} catch {
		// A provider's value whose field throws: named as any other.
	}
	return "an error";
}
