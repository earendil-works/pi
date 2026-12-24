// The calls a component test's page makes on its real server: each recorded as it is made, and any of them held back or
// refused where it leaves the page, so a case sees a loading state or a failure of a server that has neither just now.
// Everything not asked about goes to the server unchanged. Never a second implementation of a server object: a refusal
// and a wait are all it can do.

import type { Contract, Host, PiRoamPrincipal, Reference } from "@earendil-works/pi-roam/v1";

/** A call the page made. */
export type PageCall = {
	readonly contract: string;
	readonly params: unknown;
	readonly method: string;
	readonly args: readonly unknown[];
};

/** A method's next call held back: `made` once the page made it; then it goes on, or fails. */
export type HeldCall = {
	readonly made: Promise<PageCall>;
	/** Lets it go: to the server, or its answer to the page. */
	release(): void;
	/** Fails it with `error`: where the call was held, it never reaches the server. */
	refuse(error: unknown): void;
};

/** What the page called, and the calls held back (see the file's head); one held or refused that never came fails the case. */
export type PageCalls = {
	/** Every call the page made, in order. */
	readonly log: readonly PageCall[];
	/** Holds back the page's next call of `method` on an object of `Type`. */
	hold(Type: { readonly name: string }, method: string): HeldCall;
	/**
	 * Holds back what the server answers to the page's next call of `method` on an object of `Type`: an answer that comes
	 * late, true as the call was made. `refuse` loses it: the server did what was asked.
	 */
	holdAnswer(Type: { readonly name: string }, method: string): HeldCall & { readonly answered: Promise<unknown> };
	/** Fails the page's next call of `method` on an object of `Type` with `error`. */
	refuse(Type: { readonly name: string }, method: string, error: unknown): void;
	/**
	 * Refuses each new hold of an object of `Type` from now on, saying `words`; `null`: no more. A reference the page
	 * holds, or keeps for a moment after its last use, stays: refuse before the page first holds one. A person's lost
	 * right is `page.setRole`'s, not this.
	 */
	refuseHolds(Type: { readonly name: string }, words: string | null): void;
};

type Waiting = {
	/** Contract and method. */
	readonly key: string;
	readonly how: "hold" | "holdAnswer" | "refuse";
	readonly made: PromiseWithResolvers<PageCall>;
	readonly go: PromiseWithResolvers<void>;
	/** What the server answered, where its answer is what is held. */
	readonly answered: PromiseWithResolvers<unknown>;
};

/**
 * Records and controls the calls of every reference `host` hands the page, from now on; `checkUsed` throws for one held
 * or refused that the page never made. `unanswered`: the objects the page holds that are still loading, and the calls
 * still to answer.
 */
export function callsOf(host: Host<PiRoamPrincipal>): {
	readonly calls: PageCalls;
	unanswered(): readonly string[];
	checkUsed(): void;
} {
	const log: PageCall[] = [];
	const holding = new Map<Reference<Contract>, string>();
	const refusing = new Map<string, string>();
	const calling = new Map<PageCall, Promise<unknown>>();
	/** `made`'s answer, kept while it is to come. */
	const answering = (made: PageCall, answer: unknown): unknown => {
		if (!(answer instanceof Promise)) return answer;
		calling.set(made, answer);
		const answered = () => void calling.delete(made);
		answer.then(answered, answered);
		return answer;
	};
	const waiting: Waiting[] = [];
	const watched = (Type: { readonly name: string }, params: unknown, reference: object): object => {
		const wrapped = new Map<string, { readonly real: unknown; readonly call: unknown }>();
		return new Proxy(reference, {
			get: (target, member) => {
				const value: unknown = Reflect.get(target, member, target);
				if (typeof value !== "function" || typeof member !== "string") return value;
				// Given back: nothing of the harness keeps it, or what it told, from being collected.
				if (member === "release") holding.delete(reference as Reference<Contract>);
				if (LIFECYCLE.has(member)) return (value as (...args: unknown[]) => unknown).bind(target);
				const known = wrapped.get(member);
				// The same function while the reference has the same one: a component keeps it across renders.
				if (known?.real === value) return known.call;
				const call = (...all: unknown[]) => {
					const made: PageCall = { contract: Type.name, params, method: member, args: all.slice(0, -1) };
					log.push(made);
					const at = waiting.findIndex(({ key }) => key === `${Type.name} ${member}`);
					if (at === -1) return answering(made, (value as (...args: unknown[]) => unknown).apply(target, all));
					const [held] = waiting.splice(at, 1) as [Waiting];
					held.made.resolve(made);
					const ask = () => (value as (...args: unknown[]) => unknown).apply(target, all);
					if (held.how !== "holdAnswer") return answering(made, held.go.promise.then(ask));
					const answer = Promise.resolve(ask());
					held.answered.resolve(answer);
					return answering(
						made,
						held.go.promise.then(() => answer),
					);
				};
				wrapped.set(member, { real: value, call });
				return call;
			},
		});
	};
	const hold = host.hold.bind(host);
	const get = host.get.bind(host);
	Object.assign(host, {
		hold: (...args: Parameters<typeof hold>) => {
			const words = refusing.get(args[0].name);
			if (words !== undefined) throw new RefusedHold(words);
			const reference = hold(...args) as Reference<Contract>;
			holding.set(reference, args[0].name);
			return watched(args[0], args[1], reference);
		},
		get: async (...args: Parameters<typeof get>) => watched(args[0], args[1], await get(...args)),
	});
	const next = (how: Waiting["how"], Type: { readonly name: string }, method: string): Waiting => {
		const held = {
			key: `${Type.name} ${method}`,
			how,
			made: Promise.withResolvers<PageCall>(),
			go: Promise.withResolvers<void>(),
			answered: Promise.withResolvers<unknown>(),
		};
		// Refused before the page calls: the call it fails is who handles that, as the page an answer that is a failure.
		held.go.promise.catch(() => {});
		held.answered.promise.catch(() => {});
		waiting.push(held);
		return held;
	};
	const handle = ({ made, go }: Waiting): HeldCall => ({
		made: made.promise,
		release: () => go.resolve(),
		refuse: (error) => go.reject(error),
	});
	return {
		calls: {
			log,
			hold: (Type, method) => handle(next("hold", Type, method)),
			holdAnswer: (Type, method) => {
				const held = next("holdAnswer", Type, method);
				return { ...handle(held), answered: held.answered.promise };
			},
			refuse: (Type, method, error) => next("refuse", Type, method).go.reject(error),
			refuseHolds: (Type, words) => {
				if (words === null) refusing.delete(Type.name);
				else refusing.set(Type.name, words);
			},
		},
		unanswered: () => {
			const loading: string[] = [];
			for (const [reference, name] of holding) {
				const { kind } = reference.state.value;
				if (kind === "loading") loading.push(name);
				// Released, or refused: it answers no more.
				else if (kind === "ended") holding.delete(reference);
			}
			return [...loading, ...[...calling.keys()].map(({ contract, method }) => `${contract} ${method}()`)];
		},
		checkUsed: () => {
			const [never] = waiting;
			if (never !== undefined) throw new Error(`calls.${never.how}: the page never called ${never.key}`);
		},
	};
}

/** What a hold the case refused throws: the page's own report of it is no error of the page. */
class RefusedHold extends Error {
	constructor(words: string) {
		super(words);
		this.name = REFUSED_HOLD;
	}
}
/** Its name, no page code's error has it. */
export const REFUSED_HOLD = "TestRefusedHold";

/** A reference's own functions, no methods of its object. */
const LIFECYCLE = new Set(["release", "retry"]);
