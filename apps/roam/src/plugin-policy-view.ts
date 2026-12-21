// The device policy over plugins while the server runs (target §21, "Device policy over plugins"): the policy compiled
// at the start holds for the server's life; each new generation of pi.json is compiled again with the same checks, so
// the owner's Plugins page and chip say what a restart would change (`ServerRuntime.plugins.policy`), and pi.json's
// admin `/plugins/*` fields get one complete report per generation, again after each installed discovery (a denied name
// may come to match a plugin). Compiles run one at a time: a generation that came meanwhile is judged next, and one
// overtaken before its compile ended publishes nothing.

import type { Context } from "@earendil-works/chord/context";
import { type FollowObserver, type PluginsPolicy, reportError } from "@earendil-works/pi-roam/v1";
import { configSourceText } from "./api/v1/shared/config-layer.ts";
import type { ServerConfig } from "./config/config-file.ts";
import { PiConfigFile, shownPiPointer } from "./config/pi-config.ts";
import type { AdminPlaces } from "./config/places.ts";
import { FollowedValue } from "./followed-value.ts";
import {
	type PluginPolicy,
	type PluginPolicyChange,
	type PluginsConfigState,
	policyChange,
	policyReport,
	problemText,
	type SelectionLookup,
} from "./plugin-policy.ts";

/** What the view reads: the running policy, where the device policy is read, the reader, and the plugins found. */
export type PluginsPolicyViewOptions = {
	readonly policy: PluginPolicy;
	readonly places: AdminPlaces;
	readonly home: string;
	readonly config: ServerConfig;
	/** The plugins the installed discovery found, by manifest name, whatever the selection made of them. */
	readonly listed: SelectionLookup;
};

/** The device policy over plugins as the server shows it while it runs (see the file's head). */
export class PluginsPolicyView {
	readonly #options: PluginsPolicyViewOptions;
	readonly #value: FollowedValue<PluginsPolicy>;
	/** The newest state of pi.json, and the one whose compile is under way or ended last, with its change. */
	#latest: PluginsConfigState | undefined;
	#judged: { readonly state: PluginsConfigState; readonly change: PluginPolicyChange } | undefined;
	/** While a compile runs: resolved once the newest state taken is judged (`settled`). */
	#judging: PromiseWithResolvers<void> | undefined;
	#detach: (() => void) | undefined;
	#closed = false;

	constructor(options: PluginsPolicyViewOptions) {
		this.#options = options;
		this.#value = new FollowedValue(shownPolicy(options.policy, { kind: "same" }));
	}

	/** The owner's plugin roots and the pending change now. */
	get value(): PluginsPolicy {
		return this.#value.value;
	}

	/** `ServerRuntime.plugins.policy`: the owner's plugin roots and the pending change, a new value only when it changes. */
	get attach() {
		return this.#value.attach;
	}

	/** Follows pi.json from its state now on; every generation is judged and reported. */
	async start(context: Context): Promise<void> {
		const observer: FollowObserver<PluginsConfigState> = {
			advance: (call) => {
				if (call.kind === "value") this.#changed(call.value, context);
			},
			end: () => {},
		};
		const attached = await this.#options.config.attach(PiConfigFile)(observer, context);
		if (attached === undefined) return;
		this.#detach = attached.detach;
		// A generation may have come before the attachment answered: its value then is older, and taken only if newer.
		this.#changed(attached.value, context);
	}

	/**
	 * The owner's plugin roots and the pending change once every state taken so far is judged: a restart reads it after
	 * its own checks, so a file that went bad meanwhile still refuses it.
	 */
	async settled(): Promise<PluginsPolicy> {
		await this.#judging?.promise;
		return this.#value.value;
	}

	/** Reports the last judged generation again (an installed discovery may change which denied names match). */
	discovered(): void {
		if (this.#judged !== undefined && !this.#closed) this.#report(this.#judged.state, this.#judged.change);
	}

	/** Stops following pi.json; a compile under way then publishes and reports nothing. */
	close(): void {
		this.#closed = true;
		this.#detach?.();
		this.#detach = undefined;
	}

	/**
	 * Takes `state` as the newest and judges it, unless a compile runs: that one judges the newest when it ends. A state no
	 * newer than the newest taken is dropped: generations rise with every state, and the view never goes back.
	 */
	#changed(state: PluginsConfigState, context: Context): void {
		if (this.#latest !== undefined && state.generation <= this.#latest.generation) return;
		this.#latest = state;
		if (this.#judging !== undefined) return;
		this.#judging = Promise.withResolvers();
		void this.#judge(context);
	}

	/**
	 * Judges the newest state until none came during the last compile; an overtaken one publishes nothing. It ends right
	 * after it found nothing newer, in the same turn: a state that comes later starts the next judgement.
	 */
	async #judge(context: Context): Promise<void> {
		const { policy, places, home } = this.#options;
		try {
			for (let state = this.#latest; state !== undefined && state !== this.#judged?.state; state = this.#latest) {
				const change = await policyChange(policy, state, places, home, context);
				if (this.#closed) return;
				if (this.#latest !== state) continue;
				this.#judged = { state, change };
				const shown = shownPolicy(policy, shownChange(change));
				if (!samePolicy(this.#value.value, shown)) this.#value.set(shown);
				this.#report(state, change);
			}
		} catch (error) {
			reportError("pi-roam: the device policy's pending change", error, context);
		} finally {
			this.#judging?.resolve();
			this.#judging = undefined;
		}
	}

	/** Keeps the report of `state`'s generation; the reader drops it when a newer generation came. */
	#report(state: PluginsConfigState, change: PluginPolicyChange): void {
		const { policy, config, listed } = this.#options;
		config.report(PiConfigFile.name, policyReport(policy, state, change, listed));
	}
}

/** The policy as the owner's page shows it: the owner's roots in force, and the pending change. */
function shownPolicy(policy: PluginPolicy, change: PluginsPolicy["change"]): PluginsPolicy {
	const origin = policy.ownFolder.origin;
	return {
		ownFolder: { on: policy.ownFolder.on, origin: origin === undefined ? null : configSourceText(origin) },
		change,
	};
}

/** A pending change in words: the fields and files, or each problem with its file and pointer. */
function shownChange(change: PluginPolicyChange): PluginsPolicy["change"] {
	switch (change.kind) {
		case "same":
			return { kind: "same" };
		case "changed":
			return { kind: "changed", fields: [...change.fields], origins: [...change.origins] };
		case "invalid":
			// Each problem's place cut back as `pi-roam config` shows it: the pointer kept inside names what an owner may
			// not see.
			return {
				kind: "invalid",
				problems: change.problems.map((problem) => problemText({ ...problem, at: shownPiPointer(problem.at) })),
			};
	}
}

/** Whether two shown policies say the same, field by field. */
function samePolicy(a: PluginsPolicy, b: PluginsPolicy): boolean {
	if (a.ownFolder.on !== b.ownFolder.on || a.ownFolder.origin !== b.ownFolder.origin) return false;
	const [x, y] = [a.change, b.change];
	switch (x.kind) {
		case "same":
			return y.kind === "same";
		case "changed":
			return y.kind === "changed" && sameTexts(x.fields, y.fields) && sameTexts(x.origins, y.origins);
		case "invalid":
			return y.kind === "invalid" && sameTexts(x.problems, y.problems);
	}
}

/** Whether two lists of texts are the same, in order. */
function sameTexts(a: readonly string[], b: readonly string[]): boolean {
	return a.length === b.length && a.every((text, at) => text === b[at]);
}
