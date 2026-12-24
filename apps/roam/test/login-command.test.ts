// `pi-roam login` and `logout` (`src/login-command.ts`) over a stand-in Pi whose Radius sign-in moves on at each look:
// login asks how on a terminal, and without one wants a flag; through Radius it shows the code (as a QR code where the
// terminal holds it), a new one once it ran out, and the Pi's address; a Pi signed in already asks whether to keep the
// account or sign in again, and without a terminal keeps it. A sign-in is followed by its own id: one that failed, was
// replaced or got lost never reads as the account from before, and remote access turns on for the chosen account alone.
// Every failure says why and what else works; a link needs nothing of Radius. Logout signs out what is signed in or
// waiting. `terminalQr` prints exactly the code's modules. The same over the real plugin: `plugins/radius/test/`
// (`remote.test.ts`).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { JsonValue } from "@earendil-works/pi-roam/v1";
import { qrCode } from "../src/api/v1/shared/qr-code.ts";
import { type LoginPi, loginCommand, logoutCommand, radiusSignIn } from "../src/login-command.ts";
import { terminalQr } from "../src/terminal-qr.ts";

const URL = "https://radius.example/pi/org-1/server-1";
const LINK = "http://127.0.0.1:8799/_pi-roam/sign-in/owner/#token";
const OFF = { on: false, status: { status: "off" }, reason: null };
const CONNECTING = { on: true, status: { status: "connecting" }, reason: null };
const ONLINE = { on: true, status: { status: "online", url: URL }, reason: null };
const SIGNED_OUT = { status: "signedOut", signedIn: null, attempt: null, remote: OFF };

/** The Pi signed in as `user` by sign-in `signIn`, online. */
const signedInAs = (user: string, signIn: string) => ({
	status: "signedIn",
	signedIn: { signIn, user, organization: "Acme" },
	attempt: null,
	remote: ONLINE,
});
const ANN = signedInAs("Ann", "ann-1");
const BOB = signedInAs("Bob", "bob-1");

/** `account` with the command's own attempt at `outcome` (the stand-in fills in its id). */
const ours = (account: object, outcome: string, reason: string | null = null) => ({
	...account,
	attempt: { id: "ours", outcome, reason },
});

/** `account` while the command's own sign-in waits with device code `code`. */
function waiting(code: string, account: object = SIGNED_OUT) {
	const uri = "https://radius.example/pair";
	return ours({ ...account, status: "signingIn", way: "code", code, uri, link: `${uri}?code=${code}` }, "waiting");
}

/**
 * A stand-in Pi: each command answers the next of its answers (the last again and again; none: no plugin offers it; an
 * error: it failed), with every command run but `radius-status`, line printed and question asked. The person picks
 * option `pick`.
 */
function standIn(answers: Readonly<Record<string, readonly unknown[]>>, fields: Partial<LoginPi> = {}, pick = 0) {
	const ran: string[] = [];
	const args: (JsonValue | undefined)[] = [];
	const said: string[] = [];
	const asked: string[] = [];
	let attempt = "";
	const left = new Map(Object.entries(answers).map(([name, each]) => [name, [...each]]));
	const pi: LoginPi = {
		which: " --pi dev",
		publicHost: undefined,
		run: async (name, given) => {
			if (name !== "radius-status") {
				ran.push(name);
				args.push(given);
			}
			if (name === "radius-login") attempt = (given as { attempt: string }).attempt;
			const each = left.get(name);
			const answer = each !== undefined && each.length > 1 ? each.shift() : each?.[0];
			if (answer instanceof Error) throw answer;
			const own = (answer as { attempt?: { id: string } | null } | undefined)?.attempt;
			return own?.id === "ours" ? { ...(answer as object), attempt: { ...own, id: attempt } } : answer;
		},
		choose: async (question) => {
			asked.push(question);
			return pick;
		},
		say: (line) => said.push(line),
		columns: undefined,
		sleep: async () => {},
		...fields,
	};
	return { pi, ran, args, said, asked };
}

describe("pi-roam login through Radius", () => {
	it("asks how, shows the code until it is approved, and says the Pi's address once it is online", async () => {
		const { pi, ran, args, said, asked } = standIn({
			"radius-status": [
				SIGNED_OUT,
				waiting("ABCD-1234"),
				ours({ ...ANN, remote: CONNECTING }, "done"),
				ours(ANN, "done"),
			],
			"radius-login": [waiting("ABCD-1234")],
		});
		await loginCommand(undefined, pi);
		assert.deepEqual(asked, ["How do you want to open this Pi?"]);
		assert.deepEqual(ran, ["radius-login"], "the server turns remote access on, not a second command");
		assert.equal((args[0] as { remote: boolean }).remote, true);
		assert.equal(said.filter((line) => line === "Code: ABCD-1234").length, 1, "shown once, not at each look");
		assert.ok(said.includes("  https://radius.example/pair?code=ABCD-1234"));
		assert.match(said[0]!, /also turns on remote access/);
		assert.equal(said.at(-3), "Signed in to Radius as Ann (Acme). Remote access is on.");
		assert.equal(said.at(-1), `  ${URL}`);
	});

	it("shows a new code once one ran out", async () => {
		const { pi, ran, args, said } = standIn({
			"radius-status": [SIGNED_OUT, ours(SIGNED_OUT, "expired"), ours(ANN, "done")],
			"radius-login": [waiting("AAAA-1111"), waiting("BBBB-2222")],
		});
		await loginCommand("radius", pi);
		assert.deepEqual(ran, ["radius-login", "radius-login"]);
		assert.notEqual(
			(args[0] as { attempt: string }).attempt,
			(args[1] as { attempt: string }).attempt,
			"each its own id",
		);
		assert.deepEqual(
			said.filter((line) => line.startsWith("Code: ")),
			["Code: AAAA-1111", "Code: BBBB-2222"],
		);
	});

	it("says why a sign-in failed, never asking for another code", async () => {
		for (const [reason, says] of [
			["Radius said no.", /did not finish: Radius said no\./],
			[null, /did not finish: it was denied, or Radius couldn't be reached/],
		] as const) {
			const { pi, ran } = standIn({
				"radius-status": [SIGNED_OUT, ours(SIGNED_OUT, "failed", reason)],
				"radius-login": [waiting("ABCD-1234")],
			});
			await assert.rejects(loginCommand("radius", pi), says);
			assert.equal(ran.length, 1);
		}
	});

	it("says why a signed-in Pi isn't online, and the other way in for this Pi", async () => {
		const offline = { on: true, status: { status: "offline" }, reason: "Not enabled for this account." };
		const { pi } = standIn({ "radius-status": [{ ...ANN, remote: offline }] }, { choose: undefined });
		await assert.rejects(
			loginCommand("radius", pi),
			/as Ann \(Acme\), but .* online there yet: Not enabled.*\n.*`pi-roam login --pi dev --link`/,
		);
	});

	it("says that the sign-in stands when a lock keeps remote access off, after a sign-in and for a kept account", async () => {
		const off = { ...ANN, remote: OFF };
		const says = /signed in to Radius as Ann \(Acme\), but remote access is off: locked by admin\n.*--link/;
		const fresh = standIn({
			"radius-status": [SIGNED_OUT, ours(off, "done", "locked by admin")],
			"radius-login": [waiting("ABCD-1234")],
		});
		await assert.rejects(loginCommand("radius", fresh.pi), says);
		const kept = standIn({ "radius-status": [off], "radius-remote": [new Error("pi-roam: locked by admin")] });
		await assert.rejects(loginCommand(undefined, kept.pi), says);
	});

	it("leaves remote access alone for a restore's sign-in", async () => {
		const { pi, ran, args, said } = standIn({ "radius-login": [ours({ ...ANN, remote: OFF }, "done")] });
		assert.equal((await radiusSignIn(false, pi)).signedIn.user, "Ann");
		assert.deepEqual(ran, ["radius-login"]);
		assert.equal((args[0] as { remote: boolean }).remote, false);
		assert.equal(said.join("\n").includes("remote access"), false);
	});

	it("says to restart this Pi when its server is older than the command", async () => {
		const { pi } = standIn({ "radius-status": [{ status: "signedOut", problem: null }] });
		await assert.rejects(loginCommand("radius", pi), /older than this command: `pi-roam restart --pi dev`/);
	});

	it("prints the code's address as a QR code where the terminal holds it", async () => {
		const answers = {
			"radius-login": [waiting("ABCD-1234")],
			"radius-status": [ours(ANN, "done")],
		};
		const link = "https://radius.example/pair?code=ABCD-1234";
		const wide = standIn(answers, { columns: 80 });
		await radiusSignIn(false, wide.pi);
		const lines = terminalQr(link, 80)!;
		const at = wide.said.indexOf(lines[0]!);
		assert.deepEqual(wide.said.slice(at, at + lines.length), lines);
		const narrow = standIn(answers, { columns: 20 });
		await radiusSignIn(false, narrow.pi);
		assert.equal(narrow.said.join("").includes("\x1b"), false);
		assert.ok(narrow.said.includes(`  ${link}`));
	});

	it("prints the plain address as a QR code where Radius names no address with the code in it", async () => {
		const answers = {
			"radius-login": [{ ...waiting("ABCD-1234"), link: null }],
			"radius-status": [ours(ANN, "done")],
		};
		const { pi, said } = standIn(answers, { columns: 80 });
		await radiusSignIn(false, pi);
		const lines = terminalQr("https://radius.example/pair", 80)!;
		const at = said.indexOf(lines[0]!);
		assert.deepEqual(said.slice(at, at + lines.length), lines);
		assert.ok(said.includes("Code: ABCD-1234"));
	});
});

describe("pi-roam login on a Pi signed in to Radius", () => {
	it("asks whether to keep the account, whose address then shows as a QR code too", async () => {
		const { pi, ran, said, asked } = standIn({ "radius-status": [ANN] }, { columns: 80 });
		await loginCommand(undefined, pi);
		assert.deepEqual(asked, ["Signed in to Radius as Ann (Acme). How do you want to open this Pi?"]);
		assert.deepEqual(ran, []);
		const lines = terminalQr(URL, 80)!;
		const at = said.indexOf(lines[0]!);
		assert.deepEqual(said.slice(at, at + lines.length), lines);
		assert.equal(said.at(-1), `  ${URL}`);
	});

	it("turns remote access on for the kept account by its sign-in", async () => {
		const { pi, ran, args } = standIn({
			"radius-status": [{ ...ANN, remote: OFF }],
			"radius-remote": [ANN],
		});
		await loginCommand("radius", pi);
		assert.deepEqual([ran, args], [["radius-remote"], [{ on: true, signIn: "ann-1" }]]);
	});

	it("does nothing for another account that signed in, or none, while it asked", async () => {
		for (const now of [{ ...BOB, remote: OFF }, SIGNED_OUT]) {
			const { pi, ran, said } = standIn({ "radius-status": [ANN, now] });
			await assert.rejects(loginCommand(undefined, pi), /account changed meanwhile/);
			assert.deepEqual([ran, said], [[], []]);
		}
	});

	it("signs in again when asked to, also with --radius, and with a sign-in of someone else's waiting", async () => {
		for (const way of [undefined, "radius"] as const) {
			const { pi, ran, said, asked } = standIn(
				{
					"radius-status": [
						{ ...ANN, status: "signingIn", way: "browser" },
						waiting("ABCD-1234", ANN),
						ours(BOB, "done"),
					],
					"radius-login": [waiting("ABCD-1234", ANN)],
				},
				{},
				1,
			);
			await loginCommand(way, pi);
			assert.equal(asked.length, 1);
			assert.deepEqual(ran, ["radius-login"]);
			assert.ok(said.includes("Signed in to Radius as Bob (Acme). Remote access is on."));
		}
	});

	it("never takes the account from before for its own sign-in, failed, replaced or lost", async () => {
		const other = {
			...ANN,
			status: "signingIn",
			way: "code",
			attempt: { id: "other", outcome: "waiting", reason: null },
		};
		for (const [now, says] of [
			[ours(ANN, "failed", "Radius said no."), /Radius said no\./],
			[other, /ended before it was approved/],
			[ANN, /ended before it was approved/],
			[BOB, /ended before it was approved/],
		] as const) {
			const { pi, said } = standIn(
				{ "radius-status": [ANN, now], "radius-login": [waiting("ABCD-1234", ANN)] },
				{},
				1,
			);
			await assert.rejects(loginCommand(undefined, pi), says);
			assert.equal(said.join("\n").includes("Signed in"), false);
		}
	});

	it("keeps the account without a terminal, and says its address", async () => {
		const { pi, ran, said } = standIn({ "radius-status": [ANN] }, { choose: undefined });
		await loginCommand(undefined, pi);
		assert.deepEqual(ran, []);
		assert.equal(said.at(-1), `  ${URL}`);
	});
});

describe("pi-roam login by a link", () => {
	it("prints a fresh link and how to get the next one, whatever Radius answers", async () => {
		const { pi, said } = standIn({ "owner-link": [LINK], "radius-status": [new Error("Radius hangs")] });
		await loginCommand("link", pi);
		assert.equal(said[0], `Open ${LINK}`);
		assert.match(said[1]!, /`pi-roam login --pi dev` makes a new one/);
	});

	it("is the one way without the Radius plugin, asked for by no question; Radius is refused saying so", async () => {
		const { pi, asked } = standIn({ "owner-link": [LINK] });
		await loginCommand(undefined, pi);
		assert.deepEqual(asked, []);
		await assert.rejects(loginCommand("radius", pi), /its Radius plugin is off/);
	});

	it("wants a flag when nobody answers on a terminal, so no log gets a link unasked", async () => {
		const signedOut = standIn({ "radius-status": [SIGNED_OUT], "owner-link": [LINK] }, { choose: undefined });
		await assert.rejects(loginCommand(undefined, signedOut.pi), /add --radius .* or --link/);
		const noPlugin = standIn({ "owner-link": [LINK] }, { choose: undefined });
		await assert.rejects(loginCommand(undefined, noPlugin.pi), /add --link/);
		assert.deepEqual([signedOut.ran, noPlugin.ran], [[], []]);
	});
});

describe("pi-roam logout", () => {
	it("always signs out, and says what there was", async () => {
		for (const [before, says] of [
			[ANN, /^Signed out of Radius/],
			[{ ...SIGNED_OUT, status: "signInAgain" }, /^Signed out of Radius/],
			[{ ...ANN, status: "signingIn" }, /^Signed out of Radius/],
			[{ ...SIGNED_OUT, status: "signingIn" }, /^Ended the Radius sign-in/],
			[{ ...SIGNED_OUT, attempt: { id: "x", outcome: "waiting", reason: null } }, /^Ended the Radius sign-in/],
			[SIGNED_OUT, /^Not signed in to Radius\.$/],
		] as const) {
			const { pi, ran, said } = standIn({ "radius-status": [before], "radius-logout": [SIGNED_OUT] });
			await logoutCommand(pi);
			assert.deepEqual(ran, ["radius-logout"]);
			assert.match(said[0]!, says);
		}
	});

	it("fails without the Radius plugin", async () => {
		await assert.rejects(logoutCommand(standIn({}).pi), /its Radius plugin is off/);
	});
});

describe("terminalQr", () => {
	it("prints the code's modules, two rows a line, in a light margin of 4, and none where it would wrap", () => {
		const text = "https://radius.example/pair?code=ABCD-1234";
		const modules = qrCode({ text });
		const size = modules.length + 8;
		assert.equal(terminalQr(text, size - 1), undefined);
		const rows: boolean[][] = [];
		for (const line of terminalQr(text, size)!) {
			const cells = [...line.matchAll(/38;5;(\d+);48;5;(\d+)m▀/g)];
			assert.equal(cells.length, size);
			rows.push(
				cells.map((cell) => cell[1] === "16"),
				cells.map((cell) => cell[2] === "16"),
			);
		}
		for (const [y, row] of rows.entries())
			for (const [x, dark] of row.entries()) assert.equal(dark, modules[y - 4]?.[x - 4] ?? false, `${x},${y}`);
	});
});
