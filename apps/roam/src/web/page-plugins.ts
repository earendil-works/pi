// The page's side of `pi.page-plugins` (`../page-plugins.ts`): each time Chord's page reports plugins whose web facet
// failed to load (at the page's start, or at a reload with an apply's new scripts), their names and errors' lines go to
// the server, which shows them on the Plugins page, in its log and in the next apply's record. Chord reports the
// start's failures before the page has its host: they wait for it. Only an owner's page is let in: another person's
// report is refused and dropped (it stays in the console, as every report of Chord's page does).

import {
	BACKGROUND_CONTEXT,
	type FailedPlugin,
	type Host,
	isChordError,
	type PiRoamPrincipal,
	type PluginFailure,
} from "@earendil-works/pi-roam/v1";
import { failedPlugins } from "../failure-lines.ts";
import { PagePlugins } from "../page-plugins.ts";

/** The page's reports of its plugins' load failures. */
type PagePluginReports = {
	/** Chord's report of plugins that failed to load: sent once the page has its host. */
	readonly failed: (failed: readonly PluginFailure[]) => void;
	/** The page's host, once it has one. */
	readonly started: (host: Host<PiRoamPrincipal>) => void;
};

/** The page's reports of its plugins' load failures (see the file's head). */
export function pagePluginReports(): PagePluginReports {
	const host = Promise.withResolvers<Host<PiRoamPrincipal>>();
	return {
		failed: (failed) => {
			const reported = failedInPage(failed);
			void host.promise.then((ready) => send(ready, reported));
		},
		started: (ready) => host.resolve(ready),
	};
}

/** Sends `failed` on `host`; a person who is no owner is refused, and the report dropped. */
function send(host: Host<PiRoamPrincipal>, failed: FailedPlugin[]): void {
	void host
		.root(async (ctx) => (await ctx.get(PagePlugins, {})).failed({ failed }, ctx), BACKGROUND_CONTEXT)
		.catch((error: unknown) => {
			if (isChordError(error, "forbidden")) return;
			console.error("pi-roam: the page's plugin failures did not reach the server:", error);
		});
}

/** Chord's report as failures, each one's first line saying where it failed. */
function failedInPage(failed: readonly PluginFailure[]): FailedPlugin[] {
	return failedPlugins(failed).map(({ plugin, lines: [first, ...rest] }) => ({
		plugin,
		lines: [`failed to load in a page: ${first}`, ...rest],
	}));
}
