import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { Connection, RemoteError } from "../src/connection.ts";
import {
	attachTerminal,
	closeTerminal,
	type KeptTerminal,
	listTerminals,
	openTerminal,
	type TerminalOptions,
} from "../src/terminal.ts";
import { daemon } from "./daemon.ts";

const windows = process.platform === "win32";

/** Each test's runtime folders live under a short private TMPDIR: socket paths are at most 103 bytes on macOS. */
interface Place {
	tmpdir: string;
	scopes: Set<string>;
}

const places: Place[] = [];
const connections: Connection[] = [];

afterEach(async () => {
	// Close every kept terminal a test started, through the daemon, then remove the folders.
	for (const place of places.splice(0)) {
		const connection = connectTo(place);
		for (const scope of place.scopes) {
			for (const terminal of await listTerminals(connection, scope).catch(() => [])) {
				await closeTerminal(connection, scope, terminal.id).catch(() => {});
			}
		}
		await connection.close();
		rmSync(place.tmpdir, { recursive: true, force: true });
	}
	await Promise.all(connections.splice(0).map((connection) => connection.close()));
});

function newPlace(folder = mkdtempSync(windows ? join(tmpdir(), "pi-env-kept-") : "/tmp/pi-env-kept-")): Place {
	const place = { tmpdir: folder, scopes: new Set<string>() };
	places.push(place);
	return place;
}

/** A daemon whose kept terminals live under `place`. */
function connectTo(place: Place): Connection {
	const command = windows
		? [process.execPath, join(import.meta.dirname, "with-tmpdir.ts"), place.tmpdir, daemon]
		: ["/usr/bin/env", `TMPDIR=${place.tmpdir}`, daemon];
	const connection = new Connection({ command });
	connections.push(connection);
	return connection;
}

/** The runtime folder of `place`'s daemons, `pi-env-<user>` (a uid on Unix, a hash of the SID on Windows). */
function runtimeFolder(place: Place): string {
	const name = readdirSync(place.tmpdir).find((entry) => entry.startsWith("pi-env-"));
	if (name === undefined) throw new Error(`no runtime folder in ${place.tmpdir}`);
	return join(place.tmpdir, name);
}

/** Node running `script`: the same program on every system. */
function node(script: string): string[] {
	return [process.execPath, "-e", script];
}

/** A program that runs until it is killed. */
const IDLE = node("setInterval(() => {}, 100_000)");
/** An interactive shell, and the key that ends a line typed into it. */
const SHELL = windows ? ["cmd.exe"] : ["/bin/sh"];
const ENTER = windows ? "\r" : "\n";
/** The exit code of a program killed by `ptyClose`: SIGKILL's, or what TerminateJobObject sets. */
const KILLED = windows ? 1 : 137;

/** Collects output with its offsets and waits for text to appear in it. */
function collector(): {
	onData: (bytes: Uint8Array, offset: number) => void;
	text: () => string;
	offsets: number[];
	waitFor: (text: string) => Promise<void>;
} {
	const chunks: Buffer[] = [];
	const offsets: number[] = [];
	const waiting: { text: string; resolve: () => void }[] = [];
	const text = () => Buffer.concat(chunks).toString("latin1");
	return {
		text,
		offsets,
		onData: (data, offset) => {
			chunks.push(Buffer.from(data));
			offsets.push(offset);
			for (const wait of waiting.splice(0)) {
				if (text().includes(wait.text)) wait.resolve();
				else waiting.push(wait);
			}
		},
		waitFor: (wanted) =>
			text().includes(wanted)
				? Promise.resolve()
				: new Promise((resolve) => waiting.push({ text: wanted, resolve })),
	};
}

function keptOptions(
	place: Place,
	scope: string,
	argv: string[],
	onData: TerminalOptions["onData"],
	tag?: unknown,
): TerminalOptions {
	place.scopes.add(scope);
	return {
		cwd: place.tmpdir,
		argv,
		env: { PS1: "$ ", TERM: "xterm-256color" },
		cols: 80,
		rows: 24,
		keep: { scope, ...(tag === undefined ? {} : { tag }) },
		onData,
	};
}

async function until<T>(read: () => Promise<T>, done: (value: T) => boolean): Promise<T> {
	for (let tries = 0; tries < 250; tries++) {
		const value = await read();
		if (done(value)) return value;
		await new Promise((resolve) => setTimeout(resolve, 20));
	}
	throw new Error("timed out");
}

function alive(pid: number): boolean {
	try {
		process.kill(pid, 0);
		return true;
	} catch {
		return false;
	}
}

describe("kept terminals", () => {
	it("keep running when the connection ends; a new connection lists and attaches with the right offsets", async () => {
		const place = newPlace();
		const first = connectTo(place);
		const output = collector();
		const terminal = await openTerminal(
			first,
			keptOptions(
				place,
				"s",
				node("console.log('first'); setTimeout(() => console.log('second'), 1000); setInterval(() => {}, 100_000)"),
				output.onData,
				{ name: "t1" },
			),
		);
		expect(terminal.kept).toMatch(/^[a-z2-7]{12}$/);
		await output.waitFor("first");
		expect(output.offsets[0]).toBe(0);
		const seen = Buffer.byteLength(output.text(), "latin1");
		await first.close();
		await expect(terminal.exited).rejects.toBeInstanceOf(RemoteError);

		const second = connectTo(place);
		const [listed] = await until(
			() => listTerminals(second, "s"),
			(terminals) => terminals[0] !== undefined && terminals[0].end > seen,
		);
		expect(listed).toMatchObject({
			id: terminal.kept,
			pid: terminal.pid,
			tag: { name: "t1" },
			cols: 80,
			rows: 24,
			exitCode: null,
		} satisfies Partial<KeptTerminal>);
		expect(listed!.startedAt).toBeGreaterThan(Date.now() - 60_000);

		const missed = collector();
		const attached = await attachTerminal(second, {
			scope: "s",
			id: terminal.kept!,
			from: seen,
			onData: missed.onData,
		});
		expect(attached.kept).toBe(terminal.kept);
		expect(attached.attached).toMatchObject({ from: seen, skipped: 0, cols: 80, rows: 24 });
		// What was printed while detached is replay: the end at the attach is after it.
		expect(attached.attached!.end).toBeGreaterThanOrEqual(listed!.end);
		await missed.waitFor("second");
		expect(missed.offsets[0]).toBe(seen);
		expect(missed.text()).not.toContain("first");

		const all = collector();
		const replay = await attachTerminal(second, { scope: "s", id: terminal.kept!, onData: all.onData });
		await all.waitFor("second");
		expect(all.text()).toBe(output.text().slice(0, seen) + missed.text());
		attached.detach();
		replay.detach();
		await expect(attached.exited).rejects.toMatchObject({ code: "aborted" });
		expect((await listTerminals(second, "s")).map((kept) => kept.exitCode)).toEqual([null]);
	}, 20_000);

	it("reports what an offset before the kept output skipped", async () => {
		const place = newPlace();
		const connection = connectTo(place);
		const size = 5_000_000;
		const terminal = await openTerminal(
			connection,
			keptOptions(
				place,
				"s",
				node(`process.stdout.write("x".repeat(${size})); setInterval(() => {}, 100_000)`),
				() => {},
			),
		);
		// A Windows console adds a few sequences of its own to the program's output.
		const [listed] = await until(
			() => listTerminals(connection, "s"),
			(terminals) => (windows ? (terminals[0]?.end ?? 0) >= size : terminals[0]?.end === size),
		);
		const end = listed!.end;
		const kept = 4 * 1024 * 1024;
		const output = collector();
		const attached = await attachTerminal(connection, {
			scope: "s",
			id: terminal.kept!,
			from: 0,
			onData: output.onData,
		});
		expect(attached.attached).toEqual({ from: end - kept, skipped: end - kept, cols: 80, rows: 24, end });
		await until(
			async () => output.text().length,
			(length) => length === kept,
		);
		expect(output.offsets[0]).toBe(end - kept);
	}, 30_000);

	it("delivers to several attachments and takes input and resizes through any", async () => {
		const place = newPlace();
		const connection = connectTo(place);
		const opened = collector();
		const terminal = await openTerminal(connection, keptOptions(place, "s", SHELL, opened.onData));
		const other = connectTo(place);
		const attached = collector();
		const attachment = await attachTerminal(other, { scope: "s", id: terminal.kept!, onData: attached.onData });
		// Text that only the command's output has, not its echo.
		attachment.write(windows ? "echo HELLO-%COMSPEC:~0,0%42\r" : "echo HELLO-$((6 * 7))\n");
		await opened.waitFor("HELLO-42");
		await attached.waitFor("HELLO-42");
		attachment.resize(100, 30);
		attachment.write(
			windows ? `"${process.execPath}" -e "console.log('COLUMNS=' + process.stdout.columns)"\r` : "stty size\n",
		);
		await opened.waitFor(windows ? "COLUMNS=100" : "30 100");
		expect(await listTerminals(connection, "s")).toMatchObject([{ cols: 100, rows: 30 }]);
		terminal.write(`exit 3${ENTER}`);
		expect(await terminal.exited).toBe(3);
		expect(await attachment.exited).toBe(3);
		expect(attached.text()).toBe(opened.text());
	}, 20_000);

	// Windows has no process groups: there the foreground is always unknown (`terminal.test.ts`).
	it.skipIf(windows)(
		"reports the foreground job of a kept terminal",
		async () => {
			const place = newPlace();
			const connection = connectTo(place);
			const output = collector();
			const terminal = await openTerminal(connection, keptOptions(place, "s", ["/bin/sh", "-i"], output.onData));
			terminal.write("echo READY\n");
			await output.waitFor("READY");
			expect(await terminal.foreground()).toEqual({ kind: "program" });
			terminal.write("sleep 100\n");
			const named = process.platform === "darwin" || process.platform === "linux";
			const foreground = await until(
				() => terminal.foreground(),
				(front) => front.kind === "job" && (!named || front.name === "sleep"),
			);
			expect(foreground.kind === "job" && foreground.pid).not.toBe(terminal.pid);
		},
		20_000,
	);

	it("keeps an ended program's exit code and output until it is closed", async () => {
		const place = newPlace();
		const connection = connectTo(place);
		const terminal = await openTerminal(
			connection,
			keptOptions(place, "s", node("console.log('bye'); process.exitCode = 7"), () => {}),
		);
		expect(await terminal.exited).toBe(7);
		await expect(terminal.foreground()).rejects.toMatchObject({ code: "EBADF" });
		const [listed] = await listTerminals(connection, "s");
		expect(listed).toMatchObject({ id: terminal.kept, exitCode: 7 });
		expect(listed!.end).toBeGreaterThan(0);

		const output = collector();
		const attached = await attachTerminal(connection, { scope: "s", id: terminal.kept!, onData: output.onData });
		expect(await attached.exited).toBe(7);
		if (windows) expect(output.text()).toContain("bye\r\n");
		else expect(output.text()).toBe("bye\r\n");

		await closeTerminal(connection, "s", terminal.kept!);
		expect(await listTerminals(connection, "s")).toEqual([]);
		await expect(
			attachTerminal(connection, { scope: "s", id: terminal.kept!, onData: () => {} }),
		).rejects.toMatchObject({ code: "ENOENT" });
		await expect(closeTerminal(connection, "s", terminal.kept!)).rejects.toMatchObject({ code: "ENOENT" });
	}, 20_000);

	it("closing kills the program and its background jobs; attachments finish with the exit", async () => {
		const place = newPlace();
		const connection = connectTo(place);
		const output = collector();
		// A background job, which ends with the program's group: on Unix a shell's job (a process group of its own in the
		// terminal's session), on Windows a child in the program's job object.
		const background = [
			"const job = require('node:child_process').spawn(process.execPath, ['-e', 'setInterval(() => {}, 100_000)'], { stdio: 'ignore' });",
			"console.log('JOB=' + job.pid);",
			"setInterval(() => {}, 100_000);",
		].join(" ");
		const argv = windows ? node(background) : ["/bin/sh", "-i"];
		const terminal = await openTerminal(connection, keptOptions(place, "s", argv, output.onData));
		if (!windows) terminal.write("sleep 100 & echo JOB=$!\n");
		const job = await until(
			async () => /JOB=(\d+)/.exec(output.text())?.[1],
			(match) => match !== undefined,
		);
		expect(alive(Number(job))).toBe(true);
		terminal.close();
		expect(await terminal.exited).toBe(KILLED);
		await until(
			async () => alive(Number(job)) || alive(terminal.pid),
			(running) => !running,
		);
		// The holder removes its files after the attachments delivered the end (closeTerminal answers after that):
		// the listing may still show the terminal for a moment.
		await until(
			() => listTerminals(connection, "s"),
			(terminals) => terminals.length === 0,
		);
	}, 20_000);

	it("removes a scope folder only after its last close, even as another daemon opens in it", async () => {
		const place = newPlace();
		const first = connectTo(place);
		const second = connectTo(place);
		const open = (connection: Connection) =>
			openTerminal(
				connection,
				keptOptions(place, "s", IDLE, () => {}),
			);
		const active = await open(first);
		const root = runtimeFolder(place);
		const next = await open(second);
		await closeTerminal(first, "s", active.kept!);
		expect((await listTerminals(first, "s")).map(({ id }) => id)).toEqual([next.kept]);
		const [last] = await Promise.all([open(first), closeTerminal(second, "s", next.kept!)]);
		expect((await listTerminals(second, "s")).map(({ id }) => id)).toEqual([last.kept]);
		await closeTerminal(first, "s", last.kept!);
		expect(readdirSync(root)).toEqual([]);
	});

	it("keeps scopes apart", async () => {
		const place = newPlace();
		const connection = connectTo(place);
		const terminal = await openTerminal(
			connection,
			keptOptions(place, "a", IDLE, () => {}),
		);
		expect(await listTerminals(connection, "b")).toEqual([]);
		expect((await listTerminals(connection, "a")).map((kept) => kept.id)).toEqual([terminal.kept]);
		await expect(
			attachTerminal(connection, { scope: "b", id: terminal.kept!, onData: () => {} }),
		).rejects.toMatchObject({ code: "ENOENT" });
		await expect(closeTerminal(connection, "b", terminal.kept!)).rejects.toMatchObject({ code: "ENOENT" });
	}, 20_000);

	it.skipIf(process.platform !== "darwin")(
		"live in the per-user temporary folder on macOS when TMPDIR is too long for their socket paths",
		async () => {
			// A Nix shell's TMPDIR, long enough that the holders' socket paths below it would not fit in 103 bytes.
			const long = () => newPlace(mkdtempSync(`/tmp/pi-env-kept-${"x".repeat(50)}-`));
			const place = long();
			const scope = `long-${Date.now()}`;
			const output = collector();
			const terminal = await openTerminal(
				connectTo(place),
				keptOptions(place, scope, node("console.log('ready'); setInterval(() => {}, 100_000)"), output.onData),
			);
			await output.waitFor("ready");
			expect(readdirSync(place.tmpdir)).toEqual([]);
			const userTemp = execFileSync("/usr/bin/getconf", ["DARWIN_USER_TEMP_DIR"], { encoding: "utf8" }).trim();
			const folder = join(userTemp, `pi-env-${process.getuid!()}`);
			const sockets = readdirSync(folder).filter((scopeFolder) =>
				existsSync(join(folder, scopeFolder, `${terminal.kept}.sock`)),
			);
			expect(sockets).toHaveLength(1);
			// A daemon with another TMPDIR finds it, also one too long: both go to the same folder.
			const other = long();
			other.scopes.add(scope);
			const elsewhere = connectTo(other);
			expect((await listTerminals(elsewhere, scope)).map(({ id }) => id)).toEqual([terminal.kept]);
			const replay = collector();
			const attached = await attachTerminal(elsewhere, { scope, id: terminal.kept!, onData: replay.onData });
			await replay.waitFor("ready");
			attached.detach();
		},
		20_000,
	);

	it("drops a terminal whose holder was killed", async () => {
		const place = newPlace();
		const connection = connectTo(place);
		const terminal = await openTerminal(
			connection,
			keptOptions(place, "s", IDLE, () => {}),
		);
		const folder = runtimeFolder(place);
		const [scopeFolder] = readdirSync(folder);
		const metadata = JSON.parse(readFileSync(join(folder, scopeFolder!, `${terminal.kept}.json`), "utf8")) as {
			holder: number;
			pid: number;
			scope: string;
		};
		expect(metadata).toMatchObject({ pid: terminal.pid, scope: "s" });
		process.kill(metadata.holder, "SIGKILL");
		await expect(terminal.exited).rejects.toMatchObject({ code: "ECONNRESET" });
		// The orphaned program, by its pid; the hangup of its terminal (on Windows, the end of its job) may end it at any
		// moment.
		try {
			process.kill(terminal.pid, "SIGKILL");
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error;
		}
		// A listing removes a gone holder's files once its socket (or pipe) refuses connections; a holder still exiting
		// may accept one and leave the listing to time out its question.
		await until(
			async () =>
				(await listTerminals(connection, "s")).length === 0 &&
				!existsSync(join(folder, scopeFolder!, `${terminal.kept}.json`)),
			(gone) => gone,
		);
	}, 20_000);

	it("puts its socket and metadata back when a cleaner removed the runtime folder", async () => {
		const place = newPlace();
		const connection = connectTo(place);
		const terminal = await openTerminal(
			connection,
			keptOptions(place, "s", IDLE, () => {}),
		);
		const folder = runtimeFolder(place);
		rmSync(folder, { recursive: true });
		expect(await listTerminals(connection, "s")).toEqual([]);
		// The holder looks every five seconds.
		await new Promise((resolve) => setTimeout(resolve, 6000));
		expect((await listTerminals(connection, "s")).map((kept) => kept.id)).toEqual([terminal.kept]);
		const [scopeFolder] = readdirSync(folder);
		expect(existsSync(join(folder, scopeFolder!, `${terminal.kept}.json`))).toBe(true);
	}, 20_000);

	it("fails to open in a missing directory, leaving nothing behind", async () => {
		const place = newPlace();
		const connection = connectTo(place);
		const options = keptOptions(place, "s", node(""), () => {});
		await expect(openTerminal(connection, { ...options, cwd: join(place.tmpdir, "missing") })).rejects.toMatchObject({
			code: "spawn_error",
		});
		expect(await listTerminals(connection, "s")).toEqual([]);
	});

	// Unix only: a mode others may enter, and socket path lengths. A Windows folder is in the user's profile, and pipes
	// have long names.
	it.skipIf(windows)(
		"refuses a runtime folder others may enter, and socket paths that are too long",
		async () => {
			const place = newPlace();
			mkdirSync(join(place.tmpdir, `pi-env-${process.getuid!()}`), { mode: 0o755 });
			const connection = connectTo(place);
			await expect(listTerminals(connection, "s")).rejects.toMatchObject({ code: "EACCES" });
			await expect(
				openTerminal(
					connection,
					keptOptions(place, "s", ["true"], () => {}),
				),
			).rejects.toMatchObject({
				code: "EACCES",
			});

			// macOS goes to its per-user temporary folder instead (the case above).
			if (process.platform === "darwin") return;
			const long = newPlace(mkdtempSync("/tmp/pi-env-kept-"));
			const deep = join(long.tmpdir, "d".repeat(100));
			mkdirSync(deep);
			const far = connectTo({ tmpdir: deep, scopes: new Set() });
			await expect(
				openTerminal(
					far,
					keptOptions(long, "s", ["true"], () => {}),
				),
			).rejects.toMatchObject({
				code: "ENAMETOOLONG",
			});
		},
		20_000,
	);

	it("reports daemons without kept terminals as not supported", async () => {
		const connection = new Connection({ command: [process.execPath, join(import.meta.dirname, "old-daemon.ts")] });
		connections.push(connection);
		await expect(listTerminals(connection, "s")).rejects.toMatchObject({ code: "not_supported" });
		await expect(
			attachTerminal(connection, { scope: "s", id: "aaaaaaaaaaaa", onData: () => {} }),
		).rejects.toMatchObject({ code: "not_supported" });
		await expect(
			openTerminal(connection, { cwd: tmpdir(), cols: 80, rows: 24, keep: { scope: "s" }, onData: () => {} }),
		).rejects.toMatchObject({ code: "not_supported" });
	});
});
