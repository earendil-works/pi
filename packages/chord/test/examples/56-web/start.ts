// The board app's server, wired from Chord's components: a host with its store, HTTP with the links endpoint, the plugins
// component, and the web and terminal surfaces, whose facets are among the host's core facets. Examples 56 to 58 call
// `startBoard` with a copy of `plugins/` they may edit. Signing in is the app's: this one has one owner, whose token is
// made at each start and kept in a file for command-line clients; a browser gets it as a cookie from the owner link.

import { randomBytes } from "node:crypto";
import { cp, mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Context } from "../../../src/context/index.ts";
import type { Host } from "../../../src/index.ts";
import {
	createHost,
	defineFacet,
	hostKind,
	localeChoiceFacet,
	openStore,
	sqliteBackend,
	themeChoiceFacet,
	themesFacet,
	translationsFacet,
} from "../../../src/index.ts";
import { Authenticators, cookie, createHttp, Http, readCookie } from "../../../src/node/http/index.ts";
import { type AppliedChanges, createPlugins, type Plugins } from "../../../src/node/plugins/index.ts";
import { type PageAssets, pageScripts, tuiSurface, WEB_PREFIX, webSurface } from "../../../src/node/surfaces/index.ts";
import { openNodeSqliteDatabase } from "../../../src/sqlite/node.ts";
import type { BoardPrincipal } from "./app/principals.ts";
import * as v1 from "./app/v1.ts";

/** The running board. */
export type Board = {
	readonly host: Host<BoardPrincipal>;
	readonly plugins: Plugins;
	/** The hashes of the page's and the terminal's base bundles. */
	readonly web: { readonly base: string };
	readonly tui: { readonly base: string };
	/** Opens the board in a browser, signed in. */
	ownerLink(): string;
	readonly ownerTokenFile: string;
	/** Builds the edited plugins and rolls them out: the server, then the clients. */
	applyChanges(context: Context): Promise<AppliedChanges>;
	close(context: Context): Promise<void>;
};

/** The board's page: the app's own template, the surface's assets in it. */
function page(request: { readonly nonce: string }, assets: PageAssets): string {
	return [
		'<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Board</title>',
		pageScripts(assets, request.nonce),
		'</head><body><div id="root"></div></body></html>',
	].join("\n");
}

/** A data directory and a copy of the board's plugins, in a new temporary directory. */
export async function boardDirectories(): Promise<{
	readonly base: string;
	readonly dataDir: string;
	readonly root: string;
}> {
	const base = await mkdtemp(join(tmpdir(), "board-"));
	const root = join(base, "plugins");
	await cp(fileURLToPath(new URL("./plugins/", import.meta.url)), root, { recursive: true });
	return { base, dataDir: join(base, "data"), root };
}

/** Starts the board on a free loopback port, its base bundles built. */
export async function startBoard(dataDir: string, root: string, context: Context): Promise<Board> {
	const report = (error: { readonly kind: string; readonly error?: unknown }) =>
		console.error("board:", error.kind, error.error);
	await mkdir(dataDir, { recursive: true, mode: 0o700 });
	const store = await openStore(sqliteBackend(await openNodeSqliteDatabase(join(dataDir, "board.sqlite"))), context);
	const host = createHost<BoardPrincipal>({
		address: hostKind("server")(),
		principal: { kind: "server" },
		store,
		onError: report,
	});
	const http = createHttp(
		host,
		{ listen: { host: "127.0.0.1", port: 0 }, links: { path: "/chord" }, onError: report },
		context,
	);
	const api = "@board/app/v1";
	const plugins = createPlugins(
		{
			roots: [{ path: root, required: true }],
			api: { name: "@board/app", versions: ["v1"] },
			kinds: {
				server: { platform: "node", hostPackages: [api] },
				web: { platform: "browser", hostPackages: [api, `${api}/web`, "react", "react/jsx-runtime"] },
				tui: { platform: "node", hostPackages: [api, `${api}/tui`] },
			},
			publicPath: `${WEB_PREFIX}assets/`,
			onError: report,
		},
		context,
	);
	const web = webSurface<BoardPrincipal>(
		{ entry: fileURLToPath(new URL("./web/main.ts", import.meta.url)), page, plugins },
		context,
	);
	const tui = tuiSurface<BoardPrincipal>(
		{ entry: fileURLToPath(new URL("./tui/main.ts", import.meta.url)), plugins },
		context,
	);
	const token = randomBytes(32).toString("base64url");
	const core = [
		{ name: "chord.http", facet: http.facet },
		{ name: "@board/sign-in", facet: signIn(token) },
		{ name: "chord.themes", facet: themesFacet<BoardPrincipal>() },
		{ name: "chord.themes.choice", facet: themeChoiceFacet<BoardPrincipal>() },
		{ name: "chord.translations", facet: translationsFacet<BoardPrincipal>() },
		{ name: "chord.locale.choice", facet: localeChoiceFacet<BoardPrincipal>() },
		{ name: "chord.web", facet: web.facet },
		{ name: "chord.tui", facet: tui.facet },
	];
	// HTTP first: it drains the requests the host's close would cut off.
	const close = async (context: Context): Promise<void> => {
		await http.close(context);
		await host.close(context);
		await store.close(context);
		plugins.close();
	};
	try {
		await plugins.load(host, { kind: "server", core, modules: { [api]: v1 } }, context);
		const { port } = await http.listening(context);
		const ownerTokenFile = join(dataDir, "owner-token");
		await writeFile(ownerTokenFile, token, { mode: 0o600 });
		const [built, terminal] = await Promise.all([web.build(), tui.build()]);
		if (built.kind === "failed") throw built.error;
		if (terminal.kind === "failed") throw terminal.error;
		return {
			host,
			plugins,
			web: { base: built.base },
			tui: { base: terminal.base },
			ownerLink: () => `http://127.0.0.1:${port}/sign-in/${token}`,
			ownerTokenFile,
			applyChanges: (context) =>
				plugins.apply([plugins.step("server", host), web.step("web"), tui.step("tui")], context),
			close,
		};
	} catch (error) {
		await close(context);
		throw error;
	}
}

/** The owner's sign-in with `token`: a bearer token, or the cookie the owner link sets. */
function signIn(token: string) {
	const secret = randomBytes(32).toString("base64url");
	return defineFacet<BoardPrincipal>((_host, self) => {
		self.contribute(Authenticators, (request) => {
			const bearer = /^Bearer (\S+)$/.exec(request.headers.get("authorization") ?? "")?.[1];
			const given = bearer ?? readCookie(request, "board", secret);
			return given === token ? { kind: "owner" } : undefined;
		});
		self.contribute(Http, {
			routes: {
				[`GET /sign-in/${token}`]: {
					public: true,
					handler: async (request) => ({
						kind: "redirect",
						to: "/",
						headers: { "Set-Cookie": cookie("board", token, { secret, request }) },
					}),
				},
			},
		});
	});
}
