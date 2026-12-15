// What the page tells the server of its plugins (`pi.page-plugins`): each time Chord's page reports plugins whose web
// facet failed to load (at the page's start, or at a reload with an apply's new scripts), their names and errors' lines
// go to the server, which shows them on the Plugins page, in its log and in the next apply's record. Chord reports the
// start's failures before the page has its host: they wait for it. Only an owner's page is let in: another person's
// report is refused and dropped (it stays in the console, as every report of Chord's page does).

import {
	BACKGROUND_CONTEXT,
	type FailedPlugin,
	type Host,
	isChordError,
	type P4Principal,
	type PluginFailure,
	type PluginPath,
} from "@earendil-works/p4/v1";
import { linesOf } from "../failure-lines.ts";
import { PagePlugins } from "../page-plugins.ts";

/** The page's reports of its plugins' load failures to the server. */
export class PluginReports {
	#host: Host<P4Principal> | undefined;
	/** The reports made before the page had its host, in order. */
	readonly #waiting: FailedPlugin[][] = [];

	/** Chord's report of plugins that failed to load: sent, or kept until the page has its host. */
	failed(failed: readonly PluginFailure[]): void {
		const reported = failed.map(failedInPage);
		if (this.#host === undefined) this.#waiting.push(reported);
		else this.#send(this.#host, reported);
	}

	/** The page's host: the reports kept until now are sent. */
	started(host: Host<P4Principal>): void {
		this.#host = host;
		for (const reported of this.#waiting.splice(0)) this.#send(host, reported);
	}

	/** Sends `failed` on `host`; a person who is no owner is refused, and the report dropped. */
	#send(host: Host<P4Principal>, failed: FailedPlugin[]): void {
		void host
			.root(async (ctx) => (await ctx.get(PagePlugins, {})).failed({ failed }, ctx), BACKGROUND_CONTEXT)
			.catch((error: unknown) => {
				if (isChordError(error, "forbidden")) return;
				console.error("p4: the page's plugin failures did not reach the server:", error);
			});
	}
}

/** A plugin's load failure in the page, its first line saying where it failed. */
function failedInPage({ plugin, error }: PluginFailure): FailedPlugin {
	const [first, ...rest] = linesOf(error);
	// Chord's page names a plugin it was given by the server's script set: a plugin's name enters p4 here.
	return { plugin: plugin as PluginPath, lines: [`failed to load in a page: ${first}`, ...rest] };
}
