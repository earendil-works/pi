import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { realpathSync } from "node:fs";
import { appendFile, copyFile, cp, mkdir, mkdtemp, readFile, rm, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { createPlugins } from "@earendil-works/chord/plugins";
import { num, str } from "@earendil-works/pi-schema";
import { BACKGROUND_CONTEXT, follow, method, param, remote, serverHost, sessionHost, statusOf } from "@p2/app/v1";
import { CHAT_PARTICIPANT, Chat } from "../../plugins/chat/contract.ts";
import { SESSIONS_OWNER, Sessions } from "../../plugins/sessions/contract.ts";
import { SessionStatus } from "../../plugins/status/contract.ts";
import { devControl } from "../../src/hosts/dev.ts";
import { LoadedModules } from "../../src/hosts/dev-modules.ts";
import type { Host } from "../../src/runtime/chord.ts";
import type { DevCommand, DevStatus } from "../../src/runtime/dev-protocol.ts";
import { Browser, browserTests } from "./browser.ts";
import {
	clientHost,
	type Followed,
	holdWith,
	http,
	type LocalOwner,
	localOwner,
	poll,
	until,
	webAssets,
} from "./helpers.ts";

/** `npm run reload -- <args>` in `project` against the supervisor of `dataDir`: its exit code and output. */
function reloadCli(project: string, dataDir: string, args: string[] = []): Promise<{ code: number; output: string }> {
	return new Promise((resolve, reject) => {
		const command = spawn("npm", ["run", "reload", "--", ...args], {
			cwd: project,
			env: { ...process.env, P2_DATA_DIR: dataDir },
			stdio: ["ignore", "pipe", "pipe"],
		});
		let output = "";
		command.stdout.on("data", (chunk: Buffer) => {
			output += chunk.toString();
		});
		command.stderr.on("data", (chunk: Buffer) => {
			output += chunk.toString();
		});
		command.on("error", reject);
		command.on("close", (code) => resolve({ code: code ?? 1, output }));
	});
}

/** `text` with its one `from` replaced by `to`: a patch of a copied source file whose target moved fails the case. */
function patched(text: string, from: string, to: string): string {
	assert.equal(text.split(from).length, 2, `the patched file has one ${JSON.stringify(from)}`);
	return text.replace(from, to);
}

/** Local owner sessions of a dev server by port (each restart listens on a new one), signed in on first use. */
function localOwners(dataDir: string): (port: number) => Promise<LocalOwner> {
	const owners = new Map<number, Promise<LocalOwner>>();
	return (port) => {
		const known = owners.get(port);
		if (known) return known;
		const owner = localOwner({ port, dataDir });
		owners.set(port, owner);
		return owner;
	};
}

/** A test plugin's probe on session workers (`name`) and its twin on the server (`name-server`): one type, one place. */
function probes(name: string) {
	const methods = { label: method(undefined, str()), pid: method(undefined, num()) };
	return {
		worker: remote(name, {
			version: 1,
			params: { session: param.str() },
			hostAddress: sessionHost,
			methods,
		}),
		server: remote(`${name}-server`, {
			version: 1,
			params: {},
			hostAddress: serverHost,
			methods,
		}),
	};
}
const { worker: Probe, server: ServerProbe } = probes("test.dev-probe");
const contractSource = `import { num, obj, str } from "@earendil-works/pi-schema";
import { method, param, remote, serverHost, sessionHost } from "@p2/app/v1";
const methods = { label: method(undefined, str()), pid: method(undefined, num()) };
export const Probe = remote("test.dev-probe", { version: 1, params: { session: param.str() },
hostAddress: sessionHost, methods });
export const ServerProbe = remote("test.dev-probe-server", { version: 1, params: {}, hostAddress: serverHost, methods });`;
/** A probe facet of `kind` (`server` or `worker`): its probe answers the label and the process id. */
function facetSource(kind: "server" | "worker"): string {
	return `import { defineFacet } from "@p2/app/v1";
import { Probe, ServerProbe } from "./contract.ts";
import { label } from "./nested/label.ts";
const probe = () => ({ label: async () => label, pid: async () => process.pid });
export default defineFacet((host) => host.serve(${kind === "server" ? "ServerProbe" : "Probe"}, probe));`;
}

/**
 * Asserts that `path` has no route (its plugin's was removed): it answers as a path nobody registered, which a request
 * without credentials gets as the sign-in page (401), never revealing which paths exist.
 */
async function unregistered(port: number, path: string): Promise<void> {
	const gone = await http(port, path);
	const never = await http(port, "/__dev_never_registered");
	assert.deepEqual([gone.status, never.status], [401, 401], `${path}: registration was removed`);
	for (const answer of [gone, never]) assert.match(answer.body, /<title>Pi · Sign in<\/title>/);
}

/** A probe facet of `kind` whose eager object serves a route (server) and records its close in `directory`. */
function lifecycleFacet(directory: string, name: string, route: string, kind: "server" | "worker"): string {
	return `import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { defineFacet, local } from "@p2/app/v1";
import { Routes } from "@p2/app/v1/server";
import { Probe, ServerProbe } from "./contract.ts";
import { label } from "./nested/label.ts";
const Eager = local(${JSON.stringify(`test.${name}.lifecycle`)}, { version: 1, params: {}, members: {} });
export default defineFacet((host) => {
 const probe = () => ({ label: async () => label, pid: async () => process.pid });
 host.serve(${kind === "server" ? "ServerProbe" : "Probe"}, probe);
 host.serve(Eager, (_params, self) => {
  ${kind === "server" ? `self.contribute(Routes, { ${JSON.stringify(`GET ${route}`)}: (_request, response) => response.end(${JSON.stringify(name)}) });` : ""}
  self.open(async () => null, () => writeFileSync(join(${JSON.stringify(directory)}, ${JSON.stringify(`${name}-disposed-`)} + process.pid), "closed"));
  return {};
 });
});`;
}

/** A plugin directory's package.json (Chord's plugins are packages). */
const pluginPackage = (directory: string) =>
	writeFile(
		join(directory, "package.json"),
		JSON.stringify({ name: directory.split("/").at(-1), private: true, type: "module" }),
	);

const emptyFacet = 'import { defineFacet } from "@p2/app/v1"; export default defineFacet(() => {});';
const webFacet = `import "./style.css"; ${emptyFacet}`;

/**
 * Stops an `endless …` run of `chat` once its stream passed `sentinel` (the fake model's echo begins with the prompt,
 * which the switched chat code may extend), so the entry the stop keeps names it.
 */
async function stopStreamed(
	chat: { readonly view: Followed<unknown>; stop(context: typeof BACKGROUND_CONTEXT): Promise<unknown> },
	sentinel: string,
) {
	const streamed = new RegExp(`${sentinel}[^"]* streaming`);
	await until(chat.view, (value) => streamed.test(JSON.stringify(value)));
	await chat.stop(BACKGROUND_CONTEXT);
}

// The hang guard of this file's cases, far above their time: each starts dev servers and their workers again and
// again (35 s alone, 95 s at a load of 55; the suite's 120 s was hit at load 43 with nothing wrong, ERNDL-1412).
const DEV_CASE = { timeout: 600_000 };

test(
	"manual button/CLI reloads are atomic during streaming; explicit restarts preserve workers and inputs",
	DEV_CASE,
	async (t) => {
		const directory = await mkdtemp(join(tmpdir(), "p2-dev-"));
		const project = join(directory, "apps/p2");
		await mkdir(join(project, "scripts"), { recursive: true });
		for (const name of ["src", "plugins", "public"])
			await cp(new URL(`../../${name}`, import.meta.url), join(project, name), { recursive: true });
		for (const name of ["package.json", "tsconfig.json"])
			await copyFile(new URL(`../../${name}`, import.meta.url), join(project, name));
		for (const script of ["dev.mjs", "reload.mjs"])
			await copyFile(new URL(`../../scripts/${script}`, import.meta.url), join(project, "scripts", script));
		await symlink(new URL("../../node_modules", import.meta.url).pathname, join(project, "node_modules"));
		for (const name of ["packages", "node_modules", "tsconfig.json", "tsconfig.base.json"])
			await symlink(new URL(`../../../../${name}`, import.meta.url).pathname, join(directory, name));
		const probeDirectory = join(project, "plugins/dev-probe");
		await mkdir(join(probeDirectory, "nested"), { recursive: true });
		await pluginPackage(probeDirectory);
		await writeFile(join(probeDirectory, "contract.ts"), contractSource);
		await writeFile(join(probeDirectory, "style.css"), ":root { --dev-probe: 1; }");
		await writeFile(join(probeDirectory, "web.tsx"), webFacet);
		const removable = join(project, "plugins/dev-removable");
		await mkdir(join(removable, "nested"), { recursive: true });
		await pluginPackage(removable);
		await writeFile(
			join(removable, "contract.ts"),
			contractSource.replaceAll("test.dev-probe", "test.dev-removable"),
		);
		await writeFile(join(removable, "nested/label.ts"), 'export const label = "removable-plugin";');
		for (const kind of ["server", "worker"] as const)
			await writeFile(
				join(removable, `${kind}.ts`),
				lifecycleFacet(directory, "removable", "/__dev_removable", kind),
			);
		for (const kind of ["server", "worker"] as const)
			await writeFile(join(probeDirectory, `${kind}.ts`), facetSource(kind));
		await writeFile(join(probeDirectory, "nested/label.ts"), 'export const label = "original";');
		const chatInput = join(project, "plugins/chat/dev-input.ts");
		await writeFile(chatInput, "export const input = (text: string) => text;");
		const chatWorker = join(project, "plugins/chat/worker.ts");
		await writeFile(
			chatWorker,
			`import { input } from "./dev-input.ts";\n${(await readFile(chatWorker, "utf8")).replace("await content(text, files", "await content(input(text), files")}`,
		);
		const child = spawn(process.execPath, ["--import", "./src/source.ts", "scripts/dev.mjs"], {
			cwd: project,
			stdio: ["ignore", "pipe", "pipe"],
			env: {
				...process.env,
				PORT: "0",
				P2_FAKE: "1",
				P2_RADIUS: "0",
				P2_DATA_DIR: join(directory, "data"),
				P2_DEV_RESUME: "[]",
				P2_ALLOWED_HOSTS: "dev.p2.test",
				P2_PUBLIC_URL: "https://dev.p2.test",
			},
		});
		let log = "";
		child.stdout.on("data", (chunk: Buffer) => {
			log += chunk.toString();
		});
		child.stderr.on("data", (chunk: Buffer) => {
			log += chunk.toString();
		});
		// A case that timed out never reaches its catch: its dev server's log is printed then.
		t.signal.addEventListener("abort", () => console.error(log));
		const ports = () => [...log.matchAll(/p2: http:\/\/127\.0\.0\.1:(\d+)/g)].map((match) => Number(match[1]));
		let browser: Host | undefined;
		let page: Browser | undefined;
		try {
			await poll(() => ports().length === 1, "initial server");
			const port = ports()[0]!;
			const ownerOf = localOwners(join(directory, "data"));
			const local = async (at: number) => ({ Cookie: (await ownerOf(at)).cookie });
			const devState = async () => {
				const at = ports().at(-1)!;
				return JSON.parse((await http(at, "/__p2_dev", { headers: await local(at) })).body) as DevStatus;
			};
			const button = async (command: DevCommand) => {
				const at = ports().at(-1)!;
				return http(at, "/__p2_dev", {
					method: "POST",
					headers: { ...(await local(at)), Origin: `http://127.0.0.1:${at}`, "Content-Type": "application/json" },
					body: JSON.stringify(command),
				});
			};
			const cli = (args: string[] = []) => reloadCli(project, join(directory, "data"), args);
			assert.equal((await stat(join(directory, "data/dev.sock"))).mode & 0o777, 0o600);
			// New/unloaded files do not count, and a loaded runtime edit disappears on exact-content revert.
			assert.equal((await devState()).restartNeeded, false);
			await writeFile(join(project, "src/hosts/unloaded-dev-fixture.ts"), "export const unused = true;");
			await delay(150);
			assert.equal((await devState()).restartNeeded, false);
			const loadedRuntime = join(project, "src/runtime/principals.ts");
			const loadedContent = await readFile(loadedRuntime, "utf8");
			await writeFile(loadedRuntime, `${loadedContent}\n// loaded runtime edit\n`);
			await poll(async () => (await devState()).restartFiles.includes("src/runtime/principals.ts"));
			await writeFile(loadedRuntime, loadedContent);
			await poll(async () => !(await devState()).restartNeeded);
			browser = clientHost(await ownerOf(port));
			const sessions = await holdWith(browser, Sessions, {}, ...SESSIONS_OWNER);
			const first = await sessions.create({ cwd: directory }, BACKGROUND_CONTEXT);
			const second = await sessions.create({ cwd: directory }, BACKGROUND_CONTEXT);
			const unseen = browser.hold(Probe, { session: second.id }, BACKGROUND_CONTEXT);
			assert.equal(await unseen.label(BACKGROUND_CONTEXT), "original");
			const secondPid = await unseen.pid(BACKGROUND_CONTEXT);
			unseen.release();
			const chat = await holdWith(browser, Chat, { session: first.id, conversation: 1 }, ...CHAT_PARTICIPANT);
			const serverProbe = browser.hold(ServerProbe, {}, BACKGROUND_CONTEXT);
			const workerProbe = browser.hold(Probe, { session: first.id }, BACKGROUND_CONTEXT);
			assert.equal(await workerProbe.label(BACKGROUND_CONTEXT), "original");
			const firstPid = await workerProbe.pid(BACKGROUND_CONTEXT);
			// The server does not import the worker entry; this baseline must come from worker IPC metadata.
			const workerEntry = join(project, "src/hosts/worker.ts");
			const workerContent = await readFile(workerEntry, "utf8");
			await appendFile(workerEntry, "\n// loaded worker entry edit\n");
			await poll(async () => (await devState()).restartFiles.includes("src/hosts/worker.ts"));
			await writeFile(workerEntry, workerContent);
			await poll(async () => !(await devState()).restartNeeded);
			const status = await holdWith(browser, SessionStatus, {}, "statuses");
			await until(status.statuses, (value) => Boolean(value?.[first.id]?.running && value?.[second.id]?.running));
			await chat.send({ text: "endless reload-stream-sentinel", requestId: "reload-stream" }, BACKGROUND_CONTEXT);
			await until(status.statuses, (value) => value?.[first.id]?.busy.includes(1) === true);
			let publications = 0;
			const stopView = follow(chat.view, () => publications++);
			await writeFile(join(probeDirectory, "nested/label.ts"), 'export const label = "updated";');
			await writeFile(chatInput, 'export const input = (text: string) => text + " switched-code";');
			await poll(async () => (await devState()).dirty.includes("dev-probe"));
			await delay(250);
			assert.equal(await serverProbe.label(BACKGROUND_CONTEXT), "original", "Saving does not apply code");
			assert.equal(await workerProbe.label(BACKGROUND_CONTEXT), "original");
			const reloaded = await button({ action: "reload" });
			assert.equal(reloaded.status, 200, reloaded.body);
			assert.match((await devState()).message ?? "", /Reloaded.*dev-probe/);
			assert.deepEqual((await devState()).dirty, []);
			assert.equal(await serverProbe.label(BACKGROUND_CONTEXT), "updated");
			assert.equal(await workerProbe.label(BACKGROUND_CONTEXT), "updated");
			assert(publications > 2, "stream kept publishing through reload");
			assert.equal(await workerProbe.pid(BACKGROUND_CONTEXT), firstPid);
			assert(
				(await until(status.statuses, (value) => value?.[first.id]?.busy.includes(1) === true))?.[first.id]
					?.running,
			);
			// The run streams until stopped: it outlasts the reload however long a loaded machine takes (ERNDL-1412: a
			// fixed-length stream ended before a loaded reload did, and the run was no longer busy after it).
			await stopStreamed(chat, "reload-stream-sentinel");
			await until(chat.view, (value) =>
				Boolean(
					value?.entries.some(
						(entry) =>
							entry.kind === "pi.assistant" && JSON.stringify(entry.model).includes("reload-stream-sentinel"),
					),
				),
			);
			stopView();
			await chat.send({ text: "code-switch-sentinel", requestId: "code-switch" }, BACKGROUND_CONTEXT);
			await until(chat.view, (value) =>
				Boolean(
					value?.entries.some(
						(entry) =>
							entry.kind === "pi.assistant" &&
							JSON.stringify(entry.model).includes("code-switch-sentinel switched-code"),
					),
				),
			);

			// A valid server candidate and a syntactically broken worker must commit neither side.
			await writeFile(join(probeDirectory, "nested/label.ts"), 'export const label = "after-refusal";');
			await writeFile(join(probeDirectory, "worker.ts"), `${facetSource("worker")}\nthis is broken TypeScript !!!`);
			await poll(async () => (await devState()).dirty.includes("dev-probe"));
			const failedCommand = await cli();
			assert.equal(failedCommand.code, 1);
			assert.match(failedCommand.output, /Reload refused/);
			assert.equal((await devState()).phase, "error");
			assert((await devState()).dirty.includes("dev-probe"));
			assert(log.includes("Reload refused"));
			assert.equal(await serverProbe.label(BACKGROUND_CONTEXT), "updated");
			assert.equal(await workerProbe.label(BACKGROUND_CONTEXT), "updated");
			await writeFile(join(probeDirectory, "worker.ts"), facetSource("worker"));
			const fixedCommand = await cli(["dev-probe"]);
			assert.equal(fixedCommand.code, 0, fixedCommand.output);
			assert.match(fixedCommand.output, /Reloaded dev-probe/);
			assert.deepEqual((await devState()).dirty, []);
			assert.equal(await workerProbe.label(BACKGROUND_CONTEXT), "after-refusal");
			assert.equal(await serverProbe.label(BACKGROUND_CONTEXT), "after-refusal");
			// A broken web facet refuses the whole reload too: no backend change commits and the pages' code stays.
			const servedAssets = await webAssets(port, await local(port));
			await writeFile(join(probeDirectory, "nested/label.ts"), 'export const label = "after-web-refusal";');
			await writeFile(join(probeDirectory, "web.tsx"), `${webFacet}\nthis is broken TypeScript !!!`);
			await poll(async () => (await devState()).dirty.includes("dev-probe"));
			const webRefusal = await cli();
			assert.equal(webRefusal.code, 1);
			assert.match(webRefusal.output, /Reload refused/);
			assert.equal(await serverProbe.label(BACKGROUND_CONTEXT), "after-refusal");
			assert.equal(await workerProbe.label(BACKGROUND_CONTEXT), "after-refusal");
			assert.deepEqual(await webAssets(port, await local(port)), servedAssets);
			assert.equal((await http(port, servedAssets.plugins, { headers: await local(port) })).status, 200);
			await writeFile(join(probeDirectory, "nested/label.ts"), 'export const label = "after-refusal";');
			await writeFile(join(probeDirectory, "web.tsx"), webFacet);
			assert.equal((await cli(["dev-probe"])).code, 0);
			assert.equal(ports().length, 1, "plugin saves never recycle the server");

			// A remote owner (proxy + cookie).
			const invitation = JSON.parse((await http(port, "/owner-token", { headers: await local(port) })).body) as {
				token: string;
			};
			const associated = await http(port, "/owner/claim", {
				method: "POST",
				headers: {
					Host: "dev.p2.test",
					Origin: "https://dev.p2.test",
					"X-P2-Proxy-Secret": "1",
					"Content-Type": "application/json",
				},
				body: JSON.stringify(invitation),
			});
			assert.equal(associated.status, 200);
			const cookie = String(associated.headers["set-cookie"]).split(";")[0]!;
			const headers = { Host: "dev.p2.test", "X-P2-Proxy-Secret": "1", Cookie: cookie };
			const original = (await webAssets(port, headers)).plugins;
			assert.equal((await http(port, "/__p2_dev", { headers: { Host: "dev.p2.test" } })).status, 403);
			assert.equal(
				(
					await http(port, "/__p2_dev", {
						method: "POST",
						headers: await local(port),
						body: JSON.stringify({ action: "reload" }),
					})
				).status,
				403,
				"Button API requires same-origin POST",
			);
			assert.equal(
				(await http(port, "/dev.sock", { method: "POST", headers, body: JSON.stringify({ action: "reload" }) }))
					.status,
				404,
				"CLI channel is not a public route",
			);
			const missing = await cli(["missing-plugin"]);
			assert.equal(missing.code, 1);
			assert.match(missing.output, /Unknown p2 plugin/);
			assert.deepEqual((await devState()).dirty, []);

			// Browser runtime files are bundle inputs: an edit asks for a restart (or the next reload), never applies.
			const style = join(project, "src/web/style.css");
			const styleContent = await readFile(style, "utf8");
			await appendFile(style, "\n/* runtime web edit */\n");
			await poll(async () => (await devState()).restartFiles.includes("src/web/style.css"));
			await writeFile(style, styleContent);
			await poll(async () => !(await devState()).restartNeeded);
			// A plugin's web edit marks it dirty; its reload publishes the plugin's new script (the old files stay served
			// for pages loading them), and an open page applies it in place: no reload.
			if (browserTests) {
				page = await Browser.start();
				await page.signIn(await ownerOf(port));
				await page.open(`http://127.0.0.1:${port}/new`);
				await page.wait(`document.querySelector('.composer textarea') && !document.querySelector('.offline')`);
				await page.evaluate(`window.beforeReload = true`);
			}
			await appendFile(join(probeDirectory, "web.tsx"), "\nconsole.log('web edit');\n");
			await poll(async () => (await devState()).dirty.includes("dev-probe"));
			assert.equal((await webAssets(port, headers)).plugins, original, "Saving does not rebuild");
			assert.equal((await button({ action: "reload" })).status, 200);
			const updated = await webAssets(port, headers);
			assert.notEqual(updated.plugins, original);
			assert.equal((await http(port, original, { headers })).status, 200);
			await page?.wait(
				`performance.getEntriesByType('resource').some((entry) => entry.name.includes('/_chord/web/plugin/dev-probe.')) && window.beforeReload === true`,
			);

			// CSS is the plugin's own stylesheet: its edit applies in the open page too, without a reload, the base kept.
			await writeFile(join(probeDirectory, "style.css"), ":root { --dev-probe: 2; }");
			await poll(async () => (await devState()).dirty.includes("dev-probe"));
			assert.equal((await button({ action: "reload" })).status, 200);
			const afterCss = await webAssets(port, headers);
			assert.equal(afterCss.base, updated.base);
			assert.notDeepEqual(afterCss.styles, updated.styles);
			await page?.wait(
				`getComputedStyle(document.documentElement).getPropertyValue('--dev-probe').trim() === '2' && window.beforeReload === true`,
			);
			await page?.close();
			page = undefined;
			assert.equal(ports().length, 1);
			const afterSave = async (revision: number, phase = "ready") => {
				await poll(async () => {
					const state = await devState();
					return state.revision > revision && state.dirty.length > 0;
				});
				const result = await button({ action: "reload" });
				assert.equal(result.status, phase === "error" ? 409 : 200, result.body);
				assert.equal((await devState()).phase, phase);
			};
			const Removable = probes("test.dev-removable");
			const removedServer = browser.hold(Removable.server, {}, BACKGROUND_CONTEXT);
			const removedWorker = browser.hold(Removable.worker, { session: first.id }, BACKGROUND_CONTEXT);
			const removedUnseen = browser.hold(Removable.worker, { session: second.id }, BACKGROUND_CONTEXT);
			const serverPid = await removedServer.pid(BACKGROUND_CONTEXT);
			const removedPid = await removedWorker.pid(BACKGROUND_CONTEXT);
			assert.equal(await removedUnseen.label(BACKGROUND_CONTEXT), "removable-plugin");
			assert.equal((await http(port, "/__dev_removable")).body, "removable");
			await chat.send({ text: "endless plugin-removal-sentinel", requestId: "plugin-removal" }, BACKGROUND_CONTEXT);
			await until(status.statuses, (value) => value?.[first.id]?.busy.includes(1) === true);
			let revision = (await devState()).revision;
			await rm(removable, { recursive: true });
			await afterSave(revision);
			// The objects end; their holders wait for a provider again (failed, not served), until released.
			const removedRefs = [removedServer, removedWorker, removedUnseen];
			await poll(() => removedRefs.every((ref) => statusOf(ref) === "failed"));
			for (const ref of removedRefs) ref.release();
			await unregistered(port, "/__dev_removable");
			for (const pid of [serverPid, removedPid, secondPid])
				await poll(
					async () =>
						(await readFile(join(directory, `removable-disposed-${pid}`), "utf8").catch(() => "")) === "closed",
				);
			assert.equal(await workerProbe.pid(BACKGROUND_CONTEXT), firstPid);
			await until(status.statuses, (value) => value?.[first.id]?.busy.includes(1) === true);
			await stopStreamed(chat, "plugin-removal-sentinel");
			await until(chat.view, (value) =>
				Boolean(
					value?.entries.some(
						(entry) =>
							entry.kind === "pi.assistant" && JSON.stringify(entry.model).includes("plugin-removal-sentinel"),
					),
				),
			);
			const afterRemoval = await sessions.create({ cwd: directory }, BACKGROUND_CONTEXT);
			const removalChat = await holdWith(
				browser,
				Chat,
				{ session: afterRemoval.id, conversation: 1 },
				...CHAT_PARTICIPANT,
			);
			await removalChat.send({ text: "after-removal", requestId: "after-removal" }, BACKGROUND_CONTEXT);
			await until(removalChat.view, (value) =>
				Boolean(
					value?.entries.some(
						(entry) => entry.kind === "pi.assistant" && JSON.stringify(entry.model).includes("after-removal"),
					),
				),
			);

			await chat.send(
				{ text: "endless plugin-addition-sentinel", requestId: "plugin-addition" },
				BACKGROUND_CONTEXT,
			);
			await until(status.statuses, (value) => value?.[first.id]?.busy.includes(1) === true);
			revision = (await devState()).revision;
			const addedDirectory = join(project, "plugins/dev-added");
			await mkdir(join(addedDirectory, "nested"), { recursive: true });
			await pluginPackage(addedDirectory);
			await writeFile(
				join(addedDirectory, "contract.ts"),
				contractSource.replaceAll("test.dev-probe", "test.dev-added"),
			);
			await writeFile(join(addedDirectory, "nested/label.ts"), 'export const label = "added-plugin";');
			for (const kind of ["server", "worker"] as const)
				await writeFile(
					join(addedDirectory, `${kind}.ts`),
					lifecycleFacet(directory, "added", "/__dev_added", kind),
				);
			await afterSave(revision);
			const Added = probes("test.dev-added");
			const addedServer = browser.hold(Added.server, {}, BACKGROUND_CONTEXT);
			const addedWorker = browser.hold(Added.worker, { session: first.id }, BACKGROUND_CONTEXT);
			assert.equal(await addedServer.label(BACKGROUND_CONTEXT), "added-plugin");
			assert.equal(await addedWorker.label(BACKGROUND_CONTEXT), "added-plugin");
			const addedSecond = browser.hold(Added.worker, { session: second.id }, BACKGROUND_CONTEXT);
			assert.equal(await addedSecond.label(BACKGROUND_CONTEXT), "added-plugin");
			addedSecond.release();
			assert.equal((await http(port, "/__dev_added")).body, "added", "new host object activated");
			assert.equal(await workerProbe.pid(BACKGROUND_CONTEXT), firstPid);
			await until(status.statuses, (value) => value?.[first.id]?.busy.includes(1) === true);
			await stopStreamed(chat, "plugin-addition-sentinel");
			await until(chat.view, (value) =>
				Boolean(
					value?.entries.some(
						(entry) =>
							entry.kind === "pi.assistant" && JSON.stringify(entry.model).includes("plugin-addition-sentinel"),
					),
				),
			);
			const afterAddition = await sessions.create({ cwd: directory }, BACKGROUND_CONTEXT);
			const addedAfter = browser.hold(Added.worker, { session: afterAddition.id }, BACKGROUND_CONTEXT);
			assert.equal(await addedAfter.label(BACKGROUND_CONTEXT), "added-plugin");
			addedAfter.release();

			// Removing the plugin ends its objects (Chord v2 removes a held plugin too; its holders wait, not served).
			revision = (await devState()).revision;
			await rm(addedDirectory, { recursive: true });
			await afterSave(revision);
			await poll(() => statusOf(addedServer) === "failed" && statusOf(addedWorker) === "failed");
			addedServer.release();
			addedWorker.release();
			await unregistered(port, "/__dev_added");
			assert.equal(ports().length, 1, "add/remove never restarts the backend");
			assert(!log.includes("Unknown p2 plugin: dev-removable"));
			await chat.send({ text: "endless restart-stream-sentinel", requestId: "restart-stream" }, BACKGROUND_CONTEXT);
			await until(status.statuses, (value) => value?.[first.id]?.busy.includes(1) === true);
			await appendFile(join(project, "src/runtime/local-owner.ts"), "\n// restart runtime\n");
			await poll(async () => (await devState()).restartNeeded);
			await delay(700);
			assert.equal(ports().length, 1, "Runtime saves never restart automatically");
			assert.equal(await workerProbe.pid(BACKGROUND_CONTEXT), firstPid);
			const restarted = await cli(["--restart"]);
			assert.equal(restarted.code, 0, restarted.output);
			assert.match(restarted.output, /Restarted server/);
			await poll(() => ports().length === 2, "replacement server");
			await poll(async () => (await devState()).message === "Restarted server");
			assert.equal((await devState()).restartNeeded, false, JSON.stringify((await devState()).restartFiles));
			await browser.close(BACKGROUND_CONTEXT);
			browser = clientHost(await ownerOf(ports()[1]!));
			const restored = await holdWith(browser, SessionStatus, {}, "statuses");
			// Check running state before making any worker hold: this must not spawn the unseen session on demand.
			await until(restored.statuses, (value) => Boolean(value?.[first.id]?.running && value?.[second.id]?.running));
			for (const [session, pid] of [
				[first, firstPid],
				[second, secondPid],
			] as const) {
				const probe = browser.hold(Probe, { session: session.id }, BACKGROUND_CONTEXT);
				assert.notEqual(await probe.pid(BACKGROUND_CONTEXT), pid);
				probe.release();
			}
			const resumed = await holdWith(browser, Chat, { session: first.id, conversation: 1 }, ...CHAT_PARTICIPANT);
			await until(restored.statuses, (value) => value?.[first.id]?.busy.includes(1) === true);
			await stopStreamed(resumed, "restart-stream-sentinel");
			const completed = await until(resumed.view, (value) =>
				Boolean(
					value?.entries.some(
						(entry) =>
							entry.kind === "pi.assistant" && JSON.stringify(entry.model).includes("restart-stream-sentinel"),
					),
				),
			);
			assert.equal(
				completed?.entries.filter((entry) => entry.kind === "p2.input").length,
				5,
				"restart never resubmits input",
			);
			assert(log.includes("preserving 4 running workers"));
			await appendFile(join(project, "src/hosts/web.ts"), "\n// backend web server restart\n");
			await poll(async () => (await devState()).restartNeeded);
			await delay(500);
			assert.equal(ports().length, 2);
			// The button starts the same supervised path; the server answers before the shutdown cancels the request.
			const fromButton = await button({ action: "restart" });
			assert.equal(fromButton.status, 202, fromButton.body);
			assert.deepEqual(JSON.parse(fromButton.body), { ok: true, message: "Restarting server" });
			await poll(() => ports().length === 3);
			await poll(async () => (await devState()).message === "Restarted server");
			child.kill("SIGUSR2");
			await poll(() => ports().length === 4);
			await poll(async () => (await devState()).message === "Restarted server");
			// Startup refusal reaches the CLI through the supervisor's socket, which survives a failed child.
			const runtimeFile = join(project, "src/runtime/local-owner.ts");
			const validRuntime = await readFile(runtimeFile, "utf8");
			await writeFile(runtimeFile, `${validRuntime}\nthis is broken runtime code !!!\n`);
			await poll(async () => (await devState()).restartNeeded);
			const failedRestart = await cli(["--restart"]);
			assert.equal(failedRestart.code, 1);
			assert.match(failedRestart.output, /Restart refused/);
			await writeFile(runtimeFile, validRuntime);
			await delay(500);
			assert.equal(ports().length, 4, "Fixing source after a failed restart does not retry automatically");
			const recovered = await cli(["--restart"]);
			assert.equal(recovered.code, 0, recovered.output);
			await poll(() => ports().length === 5);
		} catch (error) {
			console.error(log);
			throw error;
		} finally {
			await browser?.close(BACKGROUND_CONTEXT);
			await page?.close();
			if (child.exitCode === null && child.signalCode === null) {
				const closed = once(child, "close");
				child.kill("SIGTERM");
				await closed;
			}
			await rm(directory, { recursive: true, force: true });
		}
	},
);

test("forced restarts reap locked workers before resuming their stores and end a hung reload", DEV_CASE, async (t) => {
	const directory = await mkdtemp(join(tmpdir(), "p2-dev-forced-restart-"));
	const project = join(directory, "apps/p2");
	const dataDir = join(directory, "data");
	await mkdir(join(project, "scripts"), { recursive: true });
	for (const name of ["src", "plugins", "public"])
		await cp(new URL(`../../${name}`, import.meta.url), join(project, name), { recursive: true });
	for (const name of ["package.json", "tsconfig.json"])
		await copyFile(new URL(`../../${name}`, import.meta.url), join(project, name));
	for (const script of ["dev.mjs", "reload.mjs"])
		await copyFile(new URL(`../../scripts/${script}`, import.meta.url), join(project, "scripts", script));
	await symlink(new URL("../../node_modules", import.meta.url).pathname, join(project, "node_modules"));
	for (const name of ["packages", "node_modules", "tsconfig.json", "tsconfig.base.json"])
		await symlink(new URL(`../../../../${name}`, import.meta.url).pathname, join(directory, name));

	// The old server misses its shutdown deadline before SessionHosts.close, and its worker ignores IPC disconnect.
	// This reproduces a detached lock owner that only the supervisor can reap. And a dev command the server never
	// answers, for the restart that ends it.
	const serverEntry = join(project, "src/hosts/server.ts");
	const hangOnce = (flag: string) =>
		`if (testExists(join(dataDir, "${flag}"))) { testRm(join(dataDir, "${flag}")); await new Promise<void>(() => {}); }`;
	await writeFile(
		serverEntry,
		patched(
			patched(
				`import { existsSync as testExists, rmSync as testRm } from "node:fs";\n${await readFile(serverEntry, "utf8")}`,
				"await workers.close(BACKGROUND_CONTEXT);",
				`${hangOnce("test-hang-close")}\n\t\t\t\tawait workers.close(BACKGROUND_CONTEXT);`,
			),
			"result = await execute(parseDevCommand(message.command));",
			`${hangOnce("test-hang-reload")}\n\t\t\t\t\tresult = await execute(parseDevCommand(message.command));`,
		),
	);
	const workerEntry = join(project, "src/hosts/worker.ts");
	await writeFile(
		workerEntry,
		(await readFile(workerEntry, "utf8")).replace('process.once("disconnect", () => void stop());', ""),
	);
	const probeDirectory = join(project, "plugins/dev-probe");
	await mkdir(join(probeDirectory, "nested"), { recursive: true });
	await pluginPackage(probeDirectory);
	await writeFile(join(probeDirectory, "contract.ts"), contractSource);
	await writeFile(join(probeDirectory, "nested/label.ts"), 'export const label = "forced-restart";');
	await writeFile(join(probeDirectory, "worker.ts"), facetSource("worker"));

	const environment = {
		...process.env,
		PORT: "0",
		P2_FAKE: "1",
		P2_RADIUS: "0",
		P2_DATA_DIR: dataDir,
		P2_DEV_RESUME: "[]",
	};
	const child = spawn(process.execPath, ["--import", "./src/source.ts", "scripts/dev.mjs"], {
		cwd: project,
		stdio: ["ignore", "pipe", "pipe"],
		env: environment,
	});
	let log = "";
	child.stdout.on("data", (chunk: Buffer) => {
		log += chunk.toString();
	});
	child.stderr.on("data", (chunk: Buffer) => {
		log += chunk.toString();
	});
	// A case that timed out never reaches its catch: its dev server's log is printed then.
	t.signal.addEventListener("abort", () => console.error(log));
	const ports = () => [...log.matchAll(/p2: http:\/\/127\.0\.0\.1:(\d+)/g)].map((match) => Number(match[1]));
	let browser: Host | undefined;
	let oldWorkerPid: number | undefined;
	try {
		await poll(() => ports().length === 1, "initial server");
		const ownerOf = localOwners(dataDir);
		browser = clientHost(await ownerOf(ports()[0]!));
		const sessions = await holdWith(browser, Sessions, {}, ...SESSIONS_OWNER);
		const session = await sessions.create({ cwd: directory }, BACKGROUND_CONTEXT);
		const probe = browser.hold(Probe, { session: session.id }, BACKGROUND_CONTEXT);
		const oldPid = await probe.pid(BACKGROUND_CONTEXT);
		oldWorkerPid = oldPid;
		const chat = await holdWith(browser, Chat, { session: session.id, conversation: 1 }, ...CHAT_PARTICIPANT);
		await chat.send({ text: "forced-restart-persisted", requestId: "forced-restart" }, BACKGROUND_CONTEXT);
		await until(chat.view, (value) =>
			Boolean(value?.entries.some((entry) => JSON.stringify(entry.model).includes("forced-restart-persisted"))),
		);

		// An unrelated server never waits for or steals a live data-directory lock.
		const contender = spawn(process.execPath, ["--import", "./src/source.ts", "src/hosts/server.ts"], {
			cwd: project,
			stdio: ["ignore", "pipe", "pipe"],
			env: { ...environment, P2_DEV: "0" },
		});
		let contenderLog = "";
		contender.stdout.on("data", (chunk: Buffer) => {
			contenderLog += chunk.toString();
		});
		contender.stderr.on("data", (chunk: Buffer) => {
			contenderLog += chunk.toString();
		});
		const [code] = (await once(contender, "close")) as [number | null];
		assert.notEqual(code, 0);
		assert.match(contenderLog, /Another p2 server uses /);

		await writeFile(join(dataDir, "test-hang-close"), "hang once");
		child.kill("SIGUSR2");
		await poll(() => ports().length === 2, "replacement server");
		await browser.close(BACKGROUND_CONTEXT);
		browser = clientHost(await ownerOf(ports()[1]!));
		const replacement = browser.hold(Probe, { session: session.id }, BACKGROUND_CONTEXT);
		assert.notEqual(await replacement.pid(BACKGROUND_CONTEXT), oldPid);
		await poll(() => {
			try {
				process.kill(oldPid, 0);
				return false;
			} catch {
				return true;
			}
		}, "old worker process exit");
		const restored = await holdWith(browser, Chat, { session: session.id, conversation: 1 }, ...CHAT_PARTICIPANT);
		const view = await until(restored.view, (value) =>
			Boolean(value?.entries.some((entry) => JSON.stringify(entry.model).includes("forced-restart-persisted"))),
		);
		assert.equal(view?.entries.filter((entry) => entry.kind === "p2.input").length, 1);
		assert.doesNotMatch(log, /cannot resume .*locked/);

		// No command has a deadline, and a restart is always taken: it ends a reload the server never answers.
		await writeFile(join(dataDir, "test-hang-reload"), "hang once");
		const hung = reloadCli(project, dataDir);
		await poll(
			async () => !(await stat(join(dataDir, "test-hang-reload")).catch(() => undefined)),
			"the reload sent",
		);
		const restarted = await reloadCli(project, dataDir, ["--restart"]);
		assert.equal(restarted.code, 0, restarted.output);
		assert.match(restarted.output, /Restarted server/);
		const ended = await hung;
		assert.equal(ended.code, 1);
		assert.match(ended.output, /Reload refused: Dev server exited/);
		await poll(() => ports().length === 3, "the restart's server");
	} catch (error) {
		console.error(log);
		throw error;
	} finally {
		await browser?.close(BACKGROUND_CONTEXT);
		if (child.exitCode === null && child.signalCode === null) {
			const closed = once(child, "close");
			child.kill("SIGTERM");
			await closed;
		}
		if (oldWorkerPid !== undefined) {
			try {
				process.kill(-oldWorkerPid, "SIGKILL");
			} catch {
				// The fixed supervisor already reaped it.
			}
		}
		await rm(directory, { recursive: true, force: true });
	}
});

test("a plugin whose file the adopted TUI bundle read holds other bytes is dirty until they are back, a terminal-only one too", async (t) => {
	const root = realpathSync(await mkdtemp(join(tmpdir(), "p2-dev-tui-")));
	t.after(() => rm(root, { recursive: true, force: true }));
	// `quiet` has only a TUI facet: Chord's discovery leaves it out (no facet of its kinds), p2 bundles it.
	await writeFile(join(root, "package.json"), JSON.stringify({ chord: { plugins: ["*", "!quiet"] } }));
	for (const name of ["chat", "quiet"]) {
		await mkdir(join(root, name));
		await pluginPackage(join(root, name));
		await writeFile(join(root, name, "tui.ts"), "export const tui = 1;");
	}
	await writeFile(join(root, "chat/server.ts"), 'export default "server";');
	const plugins = createPlugins(
		{ roots: [root], kinds: { server: { platform: "node", hostPackages: [] } }, onError: () => {} },
		BACKGROUND_CONTEXT,
	);
	t.after(() => plugins.close());
	await plugins.scripts("server", BACKGROUND_CONTEXT);
	const hash = createHash("sha256").update("export const tui = 1;").digest("hex");
	const read = ["chat", "quiet"].map((plugin) => ({ plugin, file: join(root, plugin, "tui.ts"), hash }));
	const dev = devControl({
		plugins,
		reload: async () => ({ plugins: [], value: undefined }),
		runtimeDirectory: root,
		setChanges: () => [],
		tuiInputs: () => read,
	});
	assert.deepEqual(dev.status().dirty, []);
	// Chord builds no TUI facet: its marks never name these edits.
	for (const plugin of ["chat", "quiet"]) await writeFile(join(root, plugin, "tui.ts"), "export const tui = 2;");
	await plugins.changedBase(BACKGROUND_CONTEXT);
	assert.deepEqual(plugins.state.value.dirty, []);
	assert.deepEqual(dev.status().dirty, ["chat", "quiet"]);
	await writeFile(join(root, "chat/tui.ts"), "export const tui = 1;");
	await rm(join(root, "quiet/tui.ts"));
	assert.deepEqual(dev.status().dirty, ["quiet"]);
});

test(
	"a TUI input replaced by a pipe is a change, read without waiting for a writer",
	{ skip: process.platform === "win32" },
	async (t) => {
		const root = realpathSync(await mkdtemp(join(tmpdir(), "p2-dev-tui-pipe-")));
		t.after(() => rm(root, { recursive: true, force: true }));
		const file = join(root, "tui.ts");
		execFileSync("mkfifo", [file]);
		const plugins = createPlugins(
			{ roots: [root], kinds: { server: { platform: "node", hostPackages: [] } }, onError: () => {} },
			BACKGROUND_CONTEXT,
		);
		t.after(() => plugins.close());
		const dev = devControl({
			plugins,
			reload: async () => ({ plugins: [], value: undefined }),
			runtimeDirectory: root,
			setChanges: () => [],
			tuiInputs: () => [{ plugin: "chat", file, hash: "the bytes it read" }],
		});
		assert.deepEqual(dev.status().dirty, ["chat"]);
	},
);

test("a status read reads and hashes the adopted TUI inputs once, also when the restart files changed", async (t) => {
	const root = realpathSync(await mkdtemp(join(tmpdir(), "p2-dev-tui-once-")));
	t.after(() => rm(root, { recursive: true, force: true }));
	const plugins = createPlugins(
		{ roots: [root], kinds: { server: { platform: "node", hostPackages: [] } }, onError: () => {} },
		BACKGROUND_CONTEXT,
	);
	t.after(() => plugins.close());
	let reads = 0;
	const loadedModules = new LoadedModules(new Map([[join(root, "runtime.ts"), "the bytes it loaded"]]));
	const dev = devControl({
		plugins,
		reload: async () => ({ plugins: [], value: undefined }),
		runtimeDirectory: root,
		loadedModules,
		setChanges: () => [],
		tuiInputs: () => {
			reads++;
			return [{ plugin: "chat", file: join(root, "tui.ts"), hash: "the bytes it read" }];
		},
	});
	const status = dev.status();
	assert.deepEqual([status.restartNeeded, status.dirty, reads], [true, ["chat"], 1]);
});
