// Errors a page hit, reported to a test server as a page reports them (`pi.page-errors`, `src/web/page-errors.ts`),
// for the tests of what reads them (the control plugin's errors tool, the Plugins page): a report of uncaught errors
// as a person's page, and a frame in a plugin's published web script, at the first place its text holds a needle, so
// the server maps it to the plugin's file as it maps a browser's frame.

import { BACKGROUND_CONTEXT, type Context, type PluginPath, until, WebScripts } from "@earendil-works/pi-roam/v1";
import { type PagePerson, type TestServer, within } from "@earendil-works/pi-roam/v1/testing";
import { PageErrors, type PageFrame } from "../src/page-errors.ts";

/** An error to report: its message and frames (the innermost first). */
export type ReportedError = { readonly message: string; readonly frames: readonly PageFrame[] };

/** Reports `errors` (each an uncaught error, hit once) as `who`'s page does. */
export async function reportPageErrors(
	server: TestServer,
	who: PagePerson,
	errors: readonly ReportedError[],
	context: Context,
): Promise<void> {
	const client = await server.client(who, context);
	const report = {
		page: "test-page",
		errors: errors.map(({ message, frames }) => ({
			kind: "uncaught" as const,
			message,
			frames: [...frames],
			components: [],
			count: 1,
		})),
		counts: [],
		dropped: 0,
	};
	await client.root(async (ctx) => (await ctx.get(PageErrors, {})).report(report, ctx), context);
}

/** Reports one uncaught error of `message` at `frame`, a component's, hit `count` times, as `who`'s page `page` does. */
export async function reportPageError(
	server: TestServer,
	who: PagePerson,
	{
		page,
		message,
		frame,
		count,
	}: {
		readonly page: string;
		readonly message: string;
		readonly frame: PageFrame;
		readonly count: number;
	},
	context: Context,
): Promise<void> {
	const client = await server.client(who, context);
	const errors = [{ kind: "uncaught" as const, message, frames: [frame], components: [frame], count }];
	await client.root(
		async (ctx) => (await ctx.get(PageErrors, {})).report({ page, errors, counts: [], dropped: 0 }, ctx),
		context,
	);
}

/**
 * A frame in plugin `plugin`'s web script as the server publishes it now (its own file), at the first place its text
 * holds `needle`, as a browser names it (its URL, line and column from 1): the function there by its published name,
 * where it is one written `function … { … needle`.
 */
export async function publishedFrame(
	server: TestServer,
	who: PagePerson,
	plugin: PluginPath,
	needle: string,
): Promise<PageFrame> {
	const client = await server.client(who, BACKGROUND_CONTEXT);
	const scripts = await client.get(WebScripts, {}, BACKGROUND_CONTEXT);
	const state = await until(
		scripts.scripts,
		(value) => value.kind === "built" && value.set.plugins.some(({ name }) => name === plugin),
		within("the plugin's script published", BACKGROUND_CONTEXT),
	);
	if (state.kind !== "built") throw new Error("never: waited for a built set");
	const url = `http://127.0.0.1:${server.port}${state.set.plugins.find(({ name }) => name === plugin)!.url}`;
	const text = await (await fetch(url)).text();
	const at = text.indexOf(needle);
	if (at < 0) throw new Error(`${plugin}'s published script holds no ${JSON.stringify(needle)}`);
	const before = text.slice(0, at).split("\n");
	const fn = /\bfunction\s+([\w$]+)\([^()]*\)\s*\{[^{}]*$/.exec(before.at(-1)!)?.[1] ?? "";
	return { fn, url, line: before.length, column: before.at(-1)!.length + 1 };
}
