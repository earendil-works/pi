// What the page need not report about a plugin turned off (target §21, "On and off", quiet hosts): Chord's page reports
// `registry_undeclared` and `unbound_long` for what other plugins contribute to an excluded plugin's registries or wait
// for of its types, which is expected. The names come from `OffPlugins` (every signed-in person's), held for the page's
// life. Until its first value, and again from the link's loss until its first value after the reconnect, those two
// reports are held, then each judged; in between they are judged at once. A hold that fails or ends reports what it held
// and judges nothing excluded until it is live again. Every other report goes on as it came.

import type { PageOptions } from "@earendil-works/chord/web";
import {
	BACKGROUND_CONTEXT,
	type ConnectionState,
	type Host,
	type HostError,
	OffPlugins,
	type PiRoamPrincipal,
	type PluginName,
} from "@earendil-works/pi-roam/v1";
import { aboutExcluded } from "../excluded-names.ts";

/** What Chord's page reports (`startPage`'s `onError`). */
type ClientError = Parameters<NonNullable<PageOptions<PiRoamPrincipal>["onError"]>>[0];

/** The page's reporter's filter (see the file's head). */
export class QuietReports {
	readonly #report: (error: ClientError) => void;
	/** The plugins excluded now; `undefined` while they are not known since the start or the last loss of the link. */
	#names: ReadonlySet<PluginName> | undefined;
	/** The reports held while the names are not known, in order. */
	#held: ClientError[] = [];

	/** Over `report`, where every report the filter keeps goes. */
	constructor(report: (error: ClientError) => void) {
		this.#report = report;
	}

	/** A report of the page's: one about an excluded plugin's name dropped, held while the names are not known. */
	error(error: ClientError): void {
		if (error.kind !== "host" || !judged(error.error)) this.#report(error);
		else if (this.#names === undefined) this.#held.push(error);
		else if (!aboutExcluded(error.error, this.#names)) this.#report(error);
	}

	/** The link's state: from its loss, the names are known again only by `OffPlugins`' first value after it. */
	connection(state: ConnectionState): void {
		if (state !== "connected") this.#names = undefined;
	}

	/** Holds `OffPlugins` on `host` for the page's life: each value it takes once live judges what is held. */
	started(host: Host<PiRoamPrincipal>): void {
		const ref = host.hold(OffPlugins, {}, BACKGROUND_CONTEXT);
		// Its state: live again after a reconnect, it gives the names known now (unchanged names send no new value).
		void ref.state
			.watch(BACKGROUND_CONTEXT)
			.then((handle) => {
				const take = (state: typeof handle.value) => {
					if (state.kind === "live") this.#take(ref.names.value);
					// Failed or ended: nothing says which plugins are off; what was held goes on, nothing judged excluded.
					else if (state.kind !== "loading") this.#take([]);
				};
				take(handle.value);
				handle.start(async (call) => {
					if (call.kind === "value") take(call.value);
				});
			})
			.catch(() => this.#take([]));
		void ref.names
			.watch(BACKGROUND_CONTEXT)
			.then((handle) =>
				handle.start(async (call) => {
					if (call.kind === "value" && ref.state.value.kind === "live") this.#take(call.value);
				}),
			)
			.catch(() => {});
	}

	/** Takes `names` as the plugins excluded now, then judges what was held. */
	#take(names: readonly PluginName[]): void {
		this.#names = new Set(names);
		const held = this.#held;
		this.#held = [];
		for (const error of held) this.error(error);
	}
}

/** Whether `error` is one the filter judges: a registry no plugin serves, or a wait unbound for long. */
function judged(error: HostError): boolean {
	return error.kind === "registry_undeclared" || error.kind === "unbound_long";
}
