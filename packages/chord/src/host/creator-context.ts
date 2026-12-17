// An object's context (§6, §8): what it keeps of the context it was created under. While its first activation runs, the
// creator's context without the creator's cancellation, so that activation is the creator's work (old work during a
// reload, its opener's gate waits, the route whose admission made it); afterwards only the creator's telemetry, so a
// long-lived object made under a short-lived call keeps neither that call, nor the attempt or object that made it, nor
// their code (a retired plugin generation).

import { NOOP_TELEMETRY_CONTEXT } from "@earendil-works/pi-telemetry";
import {
	BACKGROUND_CONTEXT,
	type Context,
	type ContextKey,
	withoutAbortSignal,
	withTelemetry,
} from "../context/index.ts";

/**
 * The context every attempt of an object runs under, and every context derived from it (an attempt's opener, its
 * routines, follows and documents): it answers as its creator's, without the creator's signal, until `cut`, and from
 * then on with the creator's telemetry only (its spans' parent, and the metrics its work counts).
 */
export class CreatorContext implements Context {
	#context: Context;
	#cut = false;

	constructor(creator: Context) {
		this.#context = withoutAbortSignal(creator);
	}

	/** None: a creator's cancellation never ends the object (derived contexts read it through `value`, as `undefined`). */
	get abortSignal(): undefined {
		return undefined;
	}

	get telemetry(): Context["telemetry"] {
		return this.#context.telemetry;
	}

	value<T>(key: ContextKey<T>): T | undefined {
		return this.#context.value(key);
	}

	toString(): string {
		return `${this.#context}.Creator`;
	}

	/** Its object's first activation ended, or the object did: it keeps only its telemetry from now on (once). */
	cut(): void {
		if (this.#cut) return;
		this.#cut = true;
		const { telemetry } = this.#context;
		this.#context =
			telemetry === NOOP_TELEMETRY_CONTEXT ? BACKGROUND_CONTEXT : withTelemetry(telemetry, BACKGROUND_CONTEXT);
	}
}
