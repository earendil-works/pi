// Work of a case in the test process that outlives it (`must-fail-a.tsx`, `scopes.tsx`).
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { BACKGROUND_CONTEXT } from "@earendil-works/pi-roam/v1";
import { caseServer, policyFolder } from "../../src/api/v1/testing/in-page/case-server.ts";
import type { TestServer } from "../../src/api/v1/testing/test-server.ts";

let going = Promise.withResolvers<void>();
let said = Promise.withResolvers<string>();

/** What the first case took of its server, for a later use: the process's, as this module is each case's own. */
const taken = globalThis as unknown as {
	takenServer?: TestServer;
	takenHost?: TestServer["host"];
};
export async function take(): Promise<number> {
	const server = caseServer();
	taken.takenServer = server;
	taken.takenHost = server.host;
	return server.port;
}

/** What each use of it says, in the case after. */
export async function useTaken(): Promise<readonly string[]> {
	const said = async (use: () => unknown) => {
		try {
			await use();
			return "used";
		} catch (error) {
			return (error as Error).message;
		}
	};
	const { takenServer, takenHost } = taken;
	return [
		await said(() => takenServer!.errors),
		await said(() => takenServer!.host),
		await said(() => takenServer!.apply(BACKGROUND_CONTEXT)),
		await said(() => takenHost!.root(async () => {}, BACKGROUND_CONTEXT)),
	];
}

/** Gives a token out: whoever holds it stays signed in while the server runs. */
export async function takeToken(): Promise<void> {
	caseServer().token({ kind: "server" });
}

/** Leaves work under way on the server. */
export async function leaveWork(): Promise<void> {
	// The server closes meanwhile.
	void caseServer()
		.host.root(() => new Promise((resolve) => setTimeout(resolve, 300)), BACKGROUND_CONTEXT)
		.catch(() => {});
}

/** Answers after the caller's case ended. */
export async function late(what: string): Promise<string> {
	await new Promise((resolve) => setTimeout(resolve, 300));
	return what;
}

/** Leaves work behind that asks for its case's server once `ask` lets it. */
export async function leaveBehind(): Promise<number> {
	going = Promise.withResolvers();
	said = Promise.withResolvers();
	void going.promise.then(() => {
		try {
			said.resolve(`has ${caseServer().port}`);
		} catch (error) {
			said.resolve((error as Error).message);
		}
	});
	return caseServer().port;
}

/** Whether this case's own of this module has work left behind: another case's is not there. */
export async function ask(): Promise<string> {
	going.resolve();
	return Promise.race([said.promise, new Promise<string>((resolve) => setTimeout(() => resolve("nothing"), 100))]);
}

/** Lets the work left behind ask once this case ended, and prints what it got. */
export async function askLater(): Promise<void> {
	await leaveBehind();
	setTimeout(() => {
		going.resolve();
		void said.promise.then((what) => console.log(`left behind: ${what}`));
	}, 500);
}

/** Reports an error on the server, as its own code does one in the background. */
export async function serverError(): Promise<void> {
	(caseServer().errors as unknown[]).push({ kind: "host", error: "in the background" });
}

/** Leaves a database, a folder and a file in the server's data. */
export async function leaveFiles(): Promise<number> {
	const { dataDir, port } = caseServer();
	await writeFile(join(dataDir, "server", "from-a.sqlite"), "");
	await mkdir(join(dataDir, "left"));
	return port;
}

export async function port(): Promise<number> {
	return caseServer().port;
}

/** Writes the machine's administrator's `pi.json`: a kind's value, locked. */
export async function lockKind(kind: string, value: object): Promise<void> {
	await writeFile(join(policyFolder(), "pi.json"), JSON.stringify({ kinds: { [kind]: { value, lock: true } } }), {
		mode: 0o600,
	});
}
