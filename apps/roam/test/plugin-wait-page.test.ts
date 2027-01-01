// What a page shows where another plugin doesn't give what it needs (`useHeld`, `useRegistryHold`, `plugin-wait.ts`), on a
// real server with real applies: the plugin named in plain words once nothing is under way, to an owner and to others,
// gone as soon as it gives it; and never while a plugin that changes its own
// contract is applied, its new script however slow, or the server restarted with it, under an open page, which passes
// through that very state. Skipped without `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { mkdtemp, realpath, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { makeWorkspace, ServerRuntime, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	BROWSER_SKIP,
	Browser,
	DESKTOP,
	ids,
	openPage,
	owner,
	person,
	thingsStore,
} from "@earendil-works/pi-roam/v1/testing";
import { ROOT } from "../src/install.ts";
import { supervisedPi } from "./supervised.ts";
import { pluginFile } from "./support.ts";

/** The voice's contract at `version`, written anew: neither serves the other. */
const contract = (version: number) => `import { plugin, Server, str } from "@earendil-works/pi-roam/v1";
export const Voice = plugin("acme.voice").remote("voice", {
	version: ${version}, params: {}, hostAddress: () => Server(), state: { said: str(), v${version}: str() },
});
`;

/** Its server, answering `text`. */
const server = (version: number, text: string) => `import { constant, defineFacet } from "@earendil-works/pi-roam/v1";
import { Voice } from "./contract.ts";
export default defineFacet((host) => host.serve(Voice, () => ({ said: constant("${text}"), v${version}: constant("") })));
`;

/** An app of plugin `name` showing the voice, and keeping every answer it drew. */
const web = (name: string) => `import { defineFacet, plugin, Translations } from "@earendil-works/pi-roam/v1";
import { appView, ErrorLine, FolderIcon, useHeld } from "@earendil-works/pi-roam/v1/web";
import { Voice } from "./contract.ts";
const mine = plugin("${name}");
const messages = mine.messages({ en: { app: "App" } });
const NONE = { parse: () => ({ value: null, inner: [] }), format: () => [] };
export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	appView(self, { id: mine.app("app"), title: messages.message("app"), icon: FolderIcon, component: App, route: NONE });
});
function App() {
	const hold = useHeld(Voice, {}, ["said"], { required: true });
	const drawn = hold.kind === "ready" ? hold.held.data.said : hold.kind === "failed" ? hold.error : hold.kind;
	// Kept over a reload of the page too.
	sessionStorage.drawn = JSON.stringify([...JSON.parse(sessionStorage.drawn ?? "[]"), drawn]);
	return <div data-voice={hold.kind}>{hold.kind === "failed" ? <ErrorLine text={hold.error} /> : drawn}</div>;
}
`;

/** Writes plugin folder `folder`'s `files` in the plugin root `root`. */
async function put(root: string, folder: string, files: Readonly<Record<string, string>>): Promise<void> {
	for (const [file, text] of Object.entries(files)) await writeFile(await pluginFile(root, folder, file), text);
}

/** Writes the voice whole at `version` in `root`, its own app with it, answering `text`. */
const voiceAt = (root: string, version: number, text: string) =>
	put(root, "voice", {
		"plugin.json": manifest(`${version}.0.0`),
		"contract.ts": contract(version),
		"server.ts": server(version, text),
		"web.tsx": web("acme.voice"),
	});

/** The plugin acme.voice's manifest at `version`. */
const manifest = (version: string) =>
	JSON.stringify({ name: "acme.voice", version, title: "Voice", description: "Speaks." });

/** Waits until the app shows `text`. */
const shows = (browser: Browser, text: string) =>
	browser.wait(`document.querySelector("[data-voice]")?.textContent.includes(${JSON.stringify(text)})`);

/** Every answer the app drew in this tab. */
const drawn = (browser: Browser) => browser.evaluate<string[]>('JSON.parse(sessionStorage.drawn ?? "[]")');

const opened = (as: Parameters<typeof openPage>[0]["as"] = owner) =>
	openPage({ plugins: [], as, viewport: DESKTOP }, context);

/** Has the page's grace (`PLUGIN_GRACE_MS`) pass in half a second: the unit test holds its length. */
const shortGrace = (browser: Browser) =>
	browser.evaluate(
		`(() => { const set = window.setTimeout; window.setTimeout = (fn, after, ...rest) => set(fn, after === 10000 ? 500 : after, ...rest); })()`,
	);

describe("what another plugin doesn't give, on a page", { skip: BROWSER_SKIP }, () => {
	it("names the plugin that serves another one, in plain words; the value once it is served", async () => {
		const page = await opened();
		try {
			await put(page.server.userRoot, "voice", {
				"plugin.json": manifest("1.6.0"),
				"contract.ts": contract(2),
				"server.ts": server(2, "two"),
			});
			await put(page.server.userRoot, "creature", { "contract.ts": contract(1), "web.tsx": web("creature") });
			await page.server.apply(context);
			await page.open("/?app=creature.app");
			await page.browser.wait(`document.querySelector('[data-voice="loading"]') !== null`);
			await shortGrace(page.browser);
			await shows(
				page.browser,
				"This needs another version of Voice (1.6.0 is installed). Update Voice, or the plugin that shows this.",
			);
			assert.deepEqual([...new Set(await drawn(page.browser))].length, 2, "loading, then the words");
			// Off: the page that met the other version says so, and not "Update" any more.
			const runtime = (await page.server.host.registry(ServerRuntime, context)).value;
			const turned = (on: boolean) =>
				runtime.plugins.change({ kind: "switch", request: { plugins: [ids.plugin("acme.voice")], on } }, context);
			await turned(false);
			await shows(page.browser, "This needs Voice, which is turned off. Turn it on to use this.");
			await turned(true);
			await shows(page.browser, "This needs another version of Voice");
			// The older version comes back: the place shows it, no reload.
			await put(page.server.userRoot, "voice", { "contract.ts": contract(1), "server.ts": server(1, "one") });
			await page.server.apply(context);
			await shows(page.browser, "one");
		} finally {
			await page.close(context);
		}
	});

	it("names the plugin whose own server code waits for another version, where the page holds only that plugin's", async () => {
		const page = await opened();
		try {
			const root = page.server.userRoot;
			await put(root, "voice", {
				"plugin.json": manifest("1.6.0"),
				"contract.ts": contract(2),
				"server.ts": server(2, "two"),
			});
			// The echo gives on what the voice says, by the voice's version 1.
			const echo = contract(1).replaceAll("acme.voice", "acme.echo").replaceAll('"voice"', '"echo"');
			await put(root, "echo", {
				"plugin.json": JSON.stringify({
					name: "acme.echo",
					version: "1.0.0",
					title: "Echo",
					description: "Echoes.",
				}),
				"voice-contract.ts": contract(1),
				"contract.ts": echo,
				"server.ts": `import { constant, defineFacet } from "@earendil-works/pi-roam/v1";
import { Voice as Echo } from "./contract.ts";
import { Voice } from "./voice-contract.ts";
export default defineFacet((host) => host.serve(Echo, (_params, _principal, self) => {
	const voice = self.get(Voice, {});
	return { said: self.derive([voice.said], ([said]) => said), v1: constant("") };
}));
`,
				"web.tsx": web("acme.echo"),
			});
			await page.server.apply(context);
			await page.open("/?app=acme.echo.app");
			await shortGrace(page.browser);
			await shows(page.browser, "Echo needs another version of a plugin it uses. Update your plugins.");
		} finally {
			await page.close(context);
		}
	});

	it("says nothing of the kind while a plugin that changed its own contract is applied under the page", async () => {
		const page = await opened();
		try {
			await voiceAt(page.server.userRoot, 1, "one");
			await page.server.apply(context);
			await page.open("/?app=acme.voice.app");
			await shows(page.browser, "one");
			await voiceAt(page.server.userRoot, 2, "two");
			await page.server.apply(context);
			await shows(page.browser, "two");
			assert.deepEqual(
				(await drawn(page.browser)).filter((text) => !["one", "two", "loading"].includes(text)),
				[],
			);
		} finally {
			await page.close(context);
		}
	});

	// Astra and Opus: the client says that it applies new code only once it has it, so a slow download looked settled.
	it("says nothing of the kind while the page's new script is still on its way, however long", async () => {
		const page = await opened();
		try {
			await voiceAt(page.server.userRoot, 1, "one");
			await page.server.apply(context);
			await page.open("/?app=acme.voice.app");
			await shows(page.browser, "one");
			await shortGrace(page.browser);
			// The page's script requests held, as a slow network holds them.
			await page.browser.evaluate(`(() => {
				const append = document.head.append;
				window.held = [];
				document.head.append = (...nodes) => window.held.push(() => append.apply(document.head, nodes));
			})()`);
			await voiceAt(page.server.userRoot, 2, "two");
			await page.server.apply(context);
			await page.browser.wait("window.held.length > 0");
			// Six graces long.
			await page.browser.evaluate("new Promise((resolve) => setTimeout(resolve, 3000))");
			await page.browser.evaluate("delete document.head.append, window.held.forEach((load) => load())");
			await shows(page.browser, "two");
			assert.deepEqual(
				(await drawn(page.browser)).filter((text) => !["one", "two", "loading"].includes(text)),
				[],
			);
		} finally {
			await page.close(context);
		}
	});

	// Astra: after a download that failed, the page can't tell which of the newer scripts it runs.
	it("says nothing more once one of the page's scripts didn't load, until the page is loaded again", async () => {
		const page = await opened();
		const words = "This needs another version of Voice";
		try {
			await put(page.server.userRoot, "voice", {
				"plugin.json": manifest("1.6.0"),
				"contract.ts": contract(2),
				"server.ts": server(2, "two"),
			});
			await put(page.server.userRoot, "creature", { "contract.ts": contract(1), "web.tsx": web("creature") });
			await page.server.apply(context);
			await page.open("/?app=creature.app");
			await shortGrace(page.browser);
			await shows(page.browser, words);
			// The next script's download fails once; the page tries again by itself.
			await page.browser.evaluate(`document.head.append = (script) => {
				delete document.head.append;
				setTimeout(() => script.dispatchEvent(new Event("error")));
			}`);
			const edited = web("creature").replace("<div data-voice", '<div data-edited="" data-voice');
			await put(page.server.userRoot, "creature", { "web.tsx": edited });
			await page.server.apply(context);
			await page.browser.wait(`document.querySelector("[data-edited]") !== null`);
			// Four graces long.
			await page.browser.evaluate("new Promise((resolve) => setTimeout(resolve, 2000))");
			assert.equal(await page.browser.evaluate(`document.querySelector("[data-voice]").textContent`), "loading");
			await page.open("/?app=creature.app");
			await shortGrace(page.browser);
			await shows(page.browser, words);
		} finally {
			await page.close(context);
		}
	});

	it("names a plugin that is off or not installed, and a registry's", async () => {
		const page = await opened((server) => person(server, { name: "Bo" }, context));
		try {
			const root = page.server.userRoot;
			const sounds = (version: number) => `import { plugin } from "@earendil-works/pi-roam/v1";
export const Sounds = plugin("acme.sounds").registry("sounds", { version: ${version} });
`;
			// A registry whose composed value is `undefined`.
			const silence = sounds(1).replaceAll("Sounds", "Silence").replace('"sounds"', '"silence"');
			await put(root, "voice", {
				"plugin.json": JSON.stringify({ ...JSON.parse(manifest("1.0.0")), default: "off" }),
				"contract.ts": contract(1),
				"server.ts": server(1, "one"),
			});
			await put(root, "sounds", {
				"plugin.json": JSON.stringify({
					name: "acme.sounds",
					version: "2.0.0",
					title: "Sounds",
					description: "Plays.",
				}),
				"contract.ts": sounds(2),
				"silence.ts": silence,
				"web.ts": `import { defineFacet } from "@earendil-works/pi-roam/v1";
import { Sounds } from "./contract.ts";
import { Silence } from "./silence.ts";
export default defineFacet((host) => {
	host.serve(Sounds, { compose: () => "sounds" });
	host.serve(Silence, { compose: () => undefined });
});
`,
			});
			await put(root, "creature", {
				"contract.ts": contract(1),
				"gone.ts": contract(1).replaceAll("acme.voice", "acme.gone"),
				"sounds.ts": sounds(1),
				"silence.ts": silence,
				"web.tsx": web("creature")
					.replace("ErrorLine,", "ErrorLine, useRegistryHold,")
					.replace(
						"function App() {",
						`import { Voice as Gone } from "./gone.ts";
import { Sounds } from "./sounds.ts";
import { Silence } from "./silence.ts";
function Place({ at, hold }) {
	return <p data-at={at}>{hold.kind === "failed" ? hold.error : hold.kind}</p>;
}
function App() {
	return <div data-voice="">
		<Place at="off" hold={useHeld(Voice, {}, ["said"], { required: true })} />
		<Place at="gone" hold={useHeld(Gone, {}, ["said"], { required: true })} />
		<Place at="registry" hold={useRegistryHold(Sounds)} />
		<Place at="nothing composed" hold={useRegistryHold(Silence)} />
	</div>;
}
function Old() {`,
					),
			});
			await page.server.apply(context);
			await page.open("/?app=creature.app");
			await page.browser.wait(`document.querySelectorAll("[data-at]").length === 4`);
			await shortGrace(page.browser);
			await shows(page.browser, "This needs another version of Sounds (2.0.0 is installed).");
			await shows(page.browser, "Voice, which is turned off");
			const places = await page.browser.evaluate<string[]>(
				`[...document.querySelectorAll("[data-at]")].map((place) => place.textContent)`,
			);
			assert.deepEqual(places, [
				"This needs Voice, which is turned off. Ask an owner to turn it on.",
				"This needs acme.gone, which isn't installed. Ask an owner to install it.",
				"This needs another version of Sounds (2.0.0 is installed). Ask an owner to update Sounds, or the plugin that shows this.",
				"ready",
			]);
		} finally {
			await page.close(context);
		}
	});

	// Mario: a hold that doesn't ask for the words behaves as it did in 1.12.0.
	it("keeps every hold loading that doesn't require the plugin: missing, off or at another version, by each hook", async () => {
		const page = await opened();
		try {
			const root = page.server.userRoot;
			// One contract for the three hooks: a thing's params, as \`useThing\` gives them.
			const of = (plugin: string, version: number) =>
				contract(version)
					.replace("acme.voice", plugin)
					.replace("params: {}", "params: { workspace: str(), thing: str() }");
			const served = { "server.ts": server(2, "two") };
			const named = (name: string, more: object) =>
				JSON.stringify({ name, version: "2.0.0", title: name, description: "Speaks.", ...more });
			await put(root, "off", {
				...served,
				"plugin.json": named("acme.off", { default: "off" }),
				"contract.ts": of("acme.off", 2),
			});
			await put(root, "other", {
				...served,
				"plugin.json": named("acme.other", {}),
				"contract.ts": of("acme.other", 2),
			});
			await put(root, "creature", {
				"off.ts": of("acme.off", 2),
				"gone.ts": of("acme.gone", 2),
				"other.ts": of("acme.other", 1),
				"contract.ts": contract(1),
				"web.tsx": web("creature").replace(
					"function App() {",
					`import { Voice as Off } from "./off.ts";
import { Voice as Gone } from "./gone.ts";
import { Voice as Other } from "./other.ts";
import { useHeldEach, useThing } from "@earendil-works/pi-roam/v1/web";
const AT = { workspace: "w", thing: "t" };
const EACH = [AT];
const READ = ["said"];
function Holds({ of, options }) {
	const holds = [
		useHeld(of, AT, READ, options),
		useHeldEach(of, EACH, READ, options)[0] ?? { kind: "loading" },
		useThing({ contract: of }, AT.workspace, AT.thing, READ, options),
	];
	return holds.map((hold, at) => (
		<p data-required={options === undefined ? "no" : "yes"} key={at}>{hold.kind === "failed" ? hold.error : hold.kind}</p>
	));
}
const REQUIRED = { required: true };
function App() {
	return <div data-voice="">{[Gone, Off, Other].map((of) => [
		<Holds key={of.name} of={of} />,
		<Holds key={of.name + " required"} of={of} options={REQUIRED} />,
	])}</div>;
}
function Old() {`,
				),
			});
			await page.server.apply(context);
			await page.open("/?app=creature.app");
			await page.browser.wait(`document.querySelectorAll("[data-required]").length === 18`);
			await shortGrace(page.browser);
			await page.browser.wait(
				`[...document.querySelectorAll("[data-required=yes]")].every((place) => place.textContent !== "loading")`,
			);
			const places = (required: string) =>
				page.browser.evaluate<string[]>(
					`[...document.querySelectorAll("[data-required=${required}]")].map((place) => place.textContent)`,
				);
			const gone = "This needs acme.gone, which isn't installed. Install it to use this.";
			const off = "This needs acme.off, which is turned off. Turn it on to use this.";
			const other =
				"This needs another version of acme.other (2.0.0 is installed). Update acme.other, or the plugin that shows this.";
			assert.deepEqual(await places("yes"), [gone, gone, gone, off, off, off, other, other, other]);
			assert.deepEqual(await places("no"), Array(9).fill("loading"));
		} finally {
			await page.close(context);
		}
	});

	// Opus and Astra: Pi Roam's own components, drawn by a plugin of somebody else's, asked for the words by themselves.
	it("changes nothing Pi Roam's own components draw in another plugin's page while Model providers is off", async () => {
		const page = await opened();
		try {
			const { session, place } = await page.server.host.root(async (ctx) => {
				const store = await thingsStore(page.server.host, ctx);
				const things = await ctx.get(Things, {});
				const by = { kind: "person", person: page.as.person } as const;
				const made = await makeWorkspace(
					things,
					SessionWorkspace,
					{ workspace: store.pi, name: "S", input: {}, by },
					ctx,
				);
				return { session: made.workspace, place: store.pi };
			}, context);
			await put(page.server.userRoot, "creature", {
				"contract.ts": contract(1),
				"web.tsx": web("creature").replace(
					"function App() {",
					`import { useComponent } from "@earendil-works/pi-roam/v1/web";
import { SessionFrame, SessionHere, StartComposer } from "@earendil-works/pi-roam/v1/web/coding";
import { FirstLogin } from "@earendil-works/pi-roam/v1/web/sessions";
import { SessionModels } from "@earendil-works/pi-roam/v1/providers";
function Drawn({ token, ...props }) {
	const Part = useComponent(token);
	return <section data-part={token.name}>{Part === undefined ? null : <Part {...props} />}</section>;
}
const NEW = { workspace: "${place}", agents: "new" };
function App() {
	// Beside them a place that asks: once it has the words, the page would show them anywhere.
	const asks = useHeld(SessionModels, NEW, [], { required: true });
	return <div data-voice="">
		<p data-asks={asks.kind}>{asks.kind === "failed" ? asks.error : null}</p>
		<Drawn token={FirstLogin} workspace="${place}" />
		<Drawn token={StartComposer} place="${place}" />
		<Drawn token={SessionFrame} session="${session}" />
		<Drawn token={SessionHere} session="${session}" />
	</div>;
}
function Old() {`,
				),
			});
			const runtime = (await page.server.host.registry(ServerRuntime, context)).value;
			await page.server.apply(context);
			await runtime.plugins.change(
				{ kind: "switch", request: { plugins: [ids.plugin("pi.providers")], on: false, others: "leave" } },
				context,
			);
			await page.open("/?app=creature.app");
			await page.browser.wait(`document.querySelectorAll("[data-part]").length === 4`);
			await shortGrace(page.browser);
			await page.browser.wait(`document.querySelector("[data-asks=failed]") !== null`);
			const said = await page.browser.evaluate<Record<string, string>>(
				`Object.fromEntries([...document.querySelectorAll("[data-part]")].map((part) => [part.dataset.part, part.textContent]))`,
			);
			assert.equal(said["pi.sessions.first-login"], "");
			assert.match(said["pi.coding.start-composer"]!, /^What do you want to do\?/);
			assert.ok(said["pi.coding.session-frame"] !== "", "the session's frame is drawn");
			for (const [part, text] of Object.entries(said)) assert.doesNotMatch(text, /This needs/, part);
		} finally {
			await page.close(context);
		}
	});

	it("says nothing of the kind over a restart that brings such a version either: the page comes back by itself", async (t) => {
		const dataDir = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-version-wait-")));
		await voiceAt(join(dataDir, "plugins"), 1, "one");
		// This checkout's own command, as a user starts it: its port stays over the restart.
		const command = ["--conditions=source", "--disable-warning=ExperimentalWarning", join(ROOT, "src/bin.ts")];
		const pi = await supervisedPi(t, command, dataDir, 100_000);
		const browser = await Browser.start();
		pi.closeFirst(() => browser.close());
		await browser.size(DESKTOP);
		await browser.open(new URL(pi.link, pi.origin).href);
		await browser.wait(`document.querySelector("[data-account], [data-place]") !== null`);
		await browser.open(`${pi.origin}/?app=acme.voice.app`);
		await shows(browser, "one");
		await voiceAt(join(dataDir, "plugins"), 2, "two");
		// Stopped and started: what a restart is to the page, without its check of the checkout's build.
		await pi.roam("stop");
		await pi.roam("start");
		await shows(browser, "two");
		assert.deepEqual(
			(await drawn(browser)).filter((text) => !["one", "two", "loading"].includes(text)),
			[],
		);
	});
});
