// What an acceptance run looks at: a list on the bench, or the app itself from a checkout. Both open a page with a chat of the same kind and answer
// the same: the page, `window.bench` in it, and `chat` to have it go on, stop or grow.

import { execFileSync, spawn } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { join, resolve } from "node:path";
import { browser } from "../browsers.mjs";

const HERE = resolve(import.meta.dirname, "..");
const ROOT = resolve(HERE, "../../..");
const WORKTREES = process.env.ACCEPT_WORKTREES ?? "/home/badlogic/worktrees";
const TEMP = process.env.ACCEPT_TEMP ?? "/home/badlogic/scratch/accept";

/** What a chat is made of, as the bench's address names it; `rows` of the acceptance list are entries here (about 2.25 a row). */
const CHAT = { seed: 1, chat: 1000, mix: "mixed", answer: 8000, rate: 150, mid: 0.3, stream: true, speed: 1, older: 0, delay: 30, after: 0 };

/** A page of `engine` at `view`, known to the app as Safari where it is WebKit. */
async function newPage(engine, view) {
	const b = await browser(engine);
	const context = await b.newContext({
		viewport: { width: view.width, height: view.height },
		deviceScaleFactor: view.scale ?? 1,
		colorScheme: view.dark ? "dark" : "light",
		bypassCSP: true,
	});
	const page = await context.newPage();
	if (engine === "webkit")
		await page.addInitScript(() => {
			const own = CSS.supports.bind(CSS);
			CSS.supports = (a, v) => (v === "-apple-system-body" ? true : v === undefined ? own(a) : own(a, v));
		});
	const faults = [];
	page.on("pageerror", (error) => {
		if (!String(error).includes("interactive-widget")) faults.push(String(error).slice(0, 200));
	});
	let loads = 0;
	page.on("load", () => {
		loads += 1;
	});
	page.on("crash", () => faults.push("THE PAGE CRASHED"));
	return { page, faults, loads: () => loads, close: () => b.close().catch(() => {}) };
}

/** List `name` of the bench served at `base`, its rows as `query` says. */
export function benchTarget(name, query, base) {
	return {
		name: `${name}${query === "" ? "" : ` (${query})`}`,
		kind: "bench",
		start: async () => {},
		stop: async () => {},
		async open(engine, view, asked = {}) {
			const opened = await newPage(engine, view);
			const { page } = opened;
			const { stream, mid, ...rest } = { ...CHAT, ...asked };
			const address = new URLSearchParams(Object.entries({ list: name, ...rest, stream: stream ? "on" : "off", mid: mid ?? "off", tickers: "on", run: "accept" }));
			const own = new URLSearchParams(query);
			for (const [key, value] of own) address.set(key, value);
			await page.goto(`${base}/bench.html?${address}`);
			await page.waitForFunction(() => window.bench?.ready, null, { timeout: 90_000 });
			const act = (what, by) =>
				page.evaluate(
					([what, by]) => {
						const { server } = window.bench;
						if (what === "start") server.start();
						else if (what === "stop") server.stop();
						else if (what === "longer") server.longer(by);
						else if (what === "speed") server.speed = by;
						return { entries: server.chat.entries.length, busy: server.busy, turns: server.turns, written: server.written };
					},
					[what, by],
				);
			return { ...opened, act, atOnce: undefined };
		},
	};
}

/** The app as it is at `where`: a commit, for which a checkout is made and built once, or the folder of one that is there and built. */
export function appTarget(where) {
	const folder = existsSync(join(where, "apps/roam")) ? resolve(where) : undefined;
	const hash = execFileSync("git", ["rev-parse", "--short=10", folder === undefined ? where : "HEAD"], { cwd: folder ?? ROOT, encoding: "utf8" }).trim();
	const checkout = folder ?? join(WORKTREES, `p4-accept-${hash}`);
	let process_;
	let ready;
	let port;
	const post = async (path, body) => {
		const answer = await fetch(`http://127.0.0.1:${port}${path}`, { method: "POST", body: JSON.stringify(body) });
		const text = await answer.text();
		if (!answer.ok) throw new Error(`app server: ${text.slice(0, 800)}`);
		return JSON.parse(text);
	};
	return {
		name: `the app at ${hash}`,
		kind: "app",
		/** Where the started app is and how to be signed in there; a chat in it, by `CHAT`'s words. */
		get ready() {
			return ready;
		},
		chat: (asked) => post("/chat", { ...CHAT, repeat: false, ...asked }),
		async start() {
			if (folder === undefined) checkoutOf(hash, checkout);
			const into = join(checkout, "apps/roam/list-bench-accept");
			rmSync(into, { recursive: true, force: true });
			mkdirSync(into, { recursive: true });
			cpSync(join(HERE, "accept/plugin"), join(into, "plugin"), { recursive: true });
			for (const name of ["accept/app-server.ts", "chat.ts", "fake-server.ts"]) cpSync(join(HERE, name), join(into, name.split("/").at(-1)));
			const temp = join(TEMP, `tmp-${hash}`);
			mkdirSync(temp, { recursive: true });
			port = await freePort();
			process_ = spawn(process.execPath, ["--conditions=source", "--disable-warning=ExperimentalWarning", "list-bench-accept/app-server.ts"], {
				cwd: join(checkout, "apps/roam"),
				env: { ...process.env, TMPDIR: temp, PORT: String(port) },
				stdio: ["ignore", "pipe", "pipe"],
			});
			let said = "";
			ready = await new Promise((done, failed) => {
				const hear = (part) => {
					said += part;
					const line = /READY (.*)\n/.exec(said);
					if (line !== null) done(JSON.parse(line[1]));
				};
				process_.stdout.on("data", hear);
				process_.stderr.on("data", hear);
				process_.on("exit", (code) => failed(new Error(`the app's server ended (${code}): ${said.slice(-2000)}`)));
				setTimeout(() => failed(new Error(`the app's server isn't ready: ${said.slice(-2000)}`)), 180_000).unref();
			});
		},
		async stop() {
			process_?.removeAllListeners("exit");
			process_?.kill("SIGTERM");
			rmSync(join(checkout, "apps/roam/list-bench-accept"), { recursive: true, force: true });
		},
		async open(engine, view, asked = {}) {
			const chat = await post("/chat", { ...CHAT, repeat: false, ...asked });
			const opened = await newPage(engine, view);
			const { page } = opened;
			await page.addInitScript(([key, value]) => localStorage.setItem(key, value), [ready.storage, ready.token]);
			await page.addInitScript(readFileSync(join(HERE, "out/measure-app.js"), "utf8"));
			await page.goto(`${ready.address}${chat.path}`);
			await page.waitForFunction(() => window.bench?.ready, null, { timeout: 90_000 });
			return {
				...opened,
				act: (what, by) => post("/do", { id: chat.id, what, by }),
				other: ready.other,
				path: chat.path,
				close: async () => {
					await opened.close();
					await post("/do", { id: chat.id, what: "gone" }).catch(() => {});
				},
			};
		},
	};
}

function freePort() {
	return new Promise((done, failed) => {
		const server = createServer().on("error", failed);
		server.listen(0, "127.0.0.1", () => {
			const { port } = server.address();
			server.close(() => done(port));
		});
	});
}

/** A built checkout of `hash` at `folder`, made once. */
function checkoutOf(hash, folder) {
	const run = (command, args, cwd) => execFileSync(command, args, { cwd, stdio: ["ignore", "ignore", "inherit"], env: { ...process.env, TMPDIR: TEMP } });
	mkdirSync(TEMP, { recursive: true });
	if (!existsSync(folder)) run("git", ["worktree", "add", "-q", "--detach", folder, hash], ROOT);
	if (existsSync(join(folder, ".accept-built"))) return;
	console.error(`building ${hash} in ${folder}: some minutes, once`);
	run("npm", ["ci", "--ignore-scripts", "--no-audit", "--no-fund"], folder);
	run("npm", ["run", "build"], folder);
	execFileSync("touch", [join(folder, ".accept-built")]);
}
