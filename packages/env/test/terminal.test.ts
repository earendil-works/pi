import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { Connection, RemoteError } from "../src/connection.ts";
import { openTerminal } from "../src/terminal.ts";
import { daemon } from "./daemon.ts";

const connections: Connection[] = [];
const dirs: string[] = [];
afterAll(() => {
	for (const connection of connections) connection.close();
	for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

function connect(): { connection: Connection; cwd: string } {
	const cwd = mkdtempSync(join(tmpdir(), "pi-env-terminal-"));
	dirs.push(cwd);
	const connection = new Connection({ command: [daemon] });
	connections.push(connection);
	return { connection, cwd };
}

/** Collects output and waits for text to appear in it. */
function collector(): {
	onData: (bytes: Uint8Array) => void;
	bytes: () => Buffer;
	waitFor: (text: string) => Promise<void>;
} {
	const chunks: Buffer[] = [];
	const waiting: { text: string; resolve: () => void }[] = [];
	const bytes = () => Buffer.concat(chunks);
	return {
		bytes,
		onData: (data) => {
			chunks.push(Buffer.from(data));
			const all = bytes().toString("latin1");
			for (const wait of waiting.splice(0)) {
				if (all.includes(wait.text)) wait.resolve();
				else waiting.push(wait);
			}
		},
		waitFor: (text) =>
			bytes().toString("latin1").includes(text)
				? Promise.resolve()
				: new Promise((resolve) => waiting.push({ text, resolve })),
	};
}

const windows = process.platform === "win32";

/** What a terminal's shell is on Unix: `sh`, the default shell for a request whose `SHELL` names it. */
const SH = { SHELL: "/bin/sh", PS1: "$ ", TERM: "xterm-256color" };

describe("openTerminal", () => {
	it.skipIf(windows)(
		"runs a program in a terminal with input, resizing and its exit code",
		async () => {
			const { connection, cwd } = connect();
			const output = collector();
			const terminal = await openTerminal(connection, {
				cwd,
				env: SH,
				cols: 80,
				rows: 24,
				onData: output.onData,
			});
			expect(terminal.pid).toBeGreaterThan(0);
			terminal.write("test -t 0 && echo IS-A-TTY; stty size; echo $TERM\n");
			await output.waitFor("IS-A-TTY");
			await output.waitFor("24 80");
			await output.waitFor("xterm-256color");
			terminal.resize(100, 30);
			terminal.write("stty size\n");
			await output.waitFor("30 100");
			terminal.write("exit 3\n");
			expect(await terminal.exited).toBe(3);
		},
		20_000,
	);

	it.skipIf(windows)(
		"reports the job in the foreground, not the shell at its prompt",
		async () => {
			const { connection, cwd } = connect();
			const output = collector();
			const terminal = await openTerminal(connection, {
				cwd,
				// Interactive on its terminal, for job control: the shell puts each job in front of the terminal.
				env: SH,
				cols: 80,
				rows: 24,
				onData: output.onData,
			});
			terminal.write("echo READY\n");
			await output.waitFor("READY");
			expect(await terminal.foreground()).toEqual({ kind: "program" });
			terminal.write("sleep 100\n");
			// The shell forks before it execs: wait until the foreground job is the command itself, not the forked shell.
			const named = process.platform === "darwin" || process.platform === "linux";
			let foreground = await terminal.foreground();
			for (
				let tries = 0;
				(foreground.kind !== "job" || (named && foreground.name !== "sleep")) && tries < 100;
				tries++
			) {
				await new Promise((resolve) => setTimeout(resolve, 20));
				foreground = await terminal.foreground();
			}
			if (foreground.kind !== "job") throw new Error(`no job in front: ${foreground.kind}`);
			expect(foreground.pid).toBeGreaterThan(0);
			expect(foreground.pid).not.toBe(terminal.pid);
			if (named) expect(foreground.name).toBe("sleep");
			terminal.close();
			await expect(terminal.exited).rejects.toMatchObject({ code: "aborted" });
			await expect(terminal.foreground()).rejects.toMatchObject({ code: "EBADF" });
		},
		20_000,
	);

	it.skipIf(windows)("delivers raw bytes, not decoded text", async () => {
		const { connection, cwd } = connect();
		const output = collector();
		const terminal = await openTerminal(connection, { cwd, env: SH, cols: 80, rows: 24, onData: output.onData });
		// The typed line echoes `\377` as text: only the program's output has the byte.
		terminal.write("printf 'a\\377b'; exit\n");
		expect(await terminal.exited).toBe(0);
		expect(output.bytes().includes(Buffer.from([0x61, 0xff, 0x62]))).toBe(true);
	});

	// A console's input is keyboard events, not a byte pipe: Windows has no `head -c` reading it raw.
	it.skipIf(windows)(
		"keeps input in order",
		async () => {
			const { connection, cwd } = connect();
			const terminal = await openTerminal(connection, { cwd, env: SH, cols: 80, rows: 24, onData: () => {} });
			// The shell reads its line; `head` then reads what follows from the terminal.
			terminal.write("exec head -c 40000 > input.txt\n");
			let text = "";
			for (let index = 0; index < 4000; index++) {
				const piece = `${String(index).padStart(9, "0")}\n`;
				text += piece;
				terminal.write(piece);
			}
			expect(await terminal.exited).toBe(0);
			expect(readFileSync(join(cwd, "input.txt"), "utf8")).toBe(text);
		},
		20_000,
	);

	it("kills the program on close", async () => {
		const { connection, cwd } = connect();
		const terminal = await openTerminal(connection, { cwd, env: SH, cols: 80, rows: 24, onData: () => {} });
		terminal.write(windows ? "ping -n 100 127.0.0.1\r" : "sleep 100\n");
		terminal.close();
		await expect(terminal.exited).rejects.toMatchObject({ code: "aborted" });
	});

	it("fails to open in a missing directory", async () => {
		const { connection, cwd } = connect();
		await expect(
			openTerminal(connection, { cwd: join(cwd, "missing"), cols: 80, rows: 24, onData: () => {} }),
		).rejects.toBeInstanceOf(RemoteError);
	});

	it("rejects writes to a terminal that does not exist", async () => {
		const { connection } = connect();
		await expect(connection.request("ptyWrite", { target: 999 })).rejects.toMatchObject({ code: "EBADF" });
	});

	it.runIf(windows)(
		"runs a program in a Windows console with input, resizing and its exit code",
		async () => {
			const { connection, cwd } = connect();
			const output = collector();
			// The Command Prompt's profile id is its path.
			const terminal = await openTerminal(connection, {
				cwd,
				profile: process.env.ComSpec ?? "C:\\Windows\\System32\\cmd.exe",
				cols: 80,
				rows: 24,
				onData: output.onData,
			});
			expect(terminal.pid).toBeGreaterThan(0);
			terminal.write("echo READY-%COMSPEC:~0,0%1\r");
			await output.waitFor("READY-1");
			terminal.resize(100, 30);
			// The marker's value only appears once the console's width was printed, never in the echoed input.
			terminal.write(`"${process.execPath}" -e "console.log('COLUMNS=' + process.stdout.columns)"\r`);
			await output.waitFor("COLUMNS=100");
			// Windows has no process groups: it can't tell a running job from the prompt.
			expect(await terminal.foreground()).toEqual({ kind: "unknown" });
			terminal.write("exit 3\r");
			expect(await terminal.exited).toBe(3);
		},
		20_000,
	);

	it.runIf(windows)(
		"passes a program's escape sequences through as written",
		async () => {
			const { connection, cwd } = connect();
			const output = collector();
			const link = "\x1b]8;;https://example.com\x1b\\link\x1b]8;;\x1b\\";
			// The machine's default terminal on Windows: a PowerShell, which the line is written in.
			const terminal = await openTerminal(connection, { cwd, cols: 80, rows: 24, onData: output.onData });
			terminal.write(
				'$e = [char]27; [Console]::Out.Write("$e]8;;https://example.com$e\\link$e]8;;$e\\`n"); exit 0\r',
			);
			expect(await terminal.exited).toBe(0);
			expect(output.bytes().toString("latin1")).toContain(`${link}\r\n`);
		},
		20_000,
	);
});
