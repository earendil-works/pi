// Tests of the launcher's credentials (slice 11 §4; fix round 1, Fable M2): a pairing answer the server sends is shown
// on the real terminal only when it is a plain code; anything else (an escape sequence) fails the pairing. A paired
// token is saved in a file only its user reads, never over an existing one.

import { readdir, readFile, stat, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { tokenOf } from "../../../src/node/tui/credentials.ts";
import { tempRoot } from "../plugins/support.ts";

/** A server answering every pairing request with `answer`. */
async function pairingServer(answer: unknown): Promise<{ url: URL; close(): void }> {
	const server = createServer((_request, response) => {
		response.writeHead(200, { "content-type": "application/json" });
		response.end(JSON.stringify(answer));
	});
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
	const { port } = server.address() as { port: number };
	return { url: new URL(`http://127.0.0.1:${port}`), close: () => server.close() };
}

describe("pairing", () => {
	it("refuses a code that is no plain code, showing nothing", async () => {
		for (const code of ["\x1b]52;c;Y3VybA==\x07", "AB\r\nCD", "x".repeat(40), 7]) {
			const server = await pairingServer({ code, poll: "p" });
			const said: string[] = [];
			await expect(
				tokenOf(
					{ kind: "pairing", label: "t" },
					server.url,
					(line) => said.push(line),
					new AbortController().signal,
				),
			).rejects.toThrow("pairing answer is malformed");
			expect(said).toEqual([]);
			server.close();
		}
	});

	it("saves the token with mode 0600 in one step, and leaves a file already there alone", async () => {
		const server = await pairingServer({ code: "ABCD-EFGH", poll: "p", status: "approved", token: "one" });
		const dir = await tempRoot();
		const pair = (save: string) =>
			tokenOf({ kind: "pairing", label: "t", save }, server.url, () => {}, new AbortController().signal);
		const saved = join(dir, "token");
		await writeFile(join(dir, "mine"), "mine");
		expect(await Promise.all([pair(saved), pair(join(dir, "mine"))])).toEqual(["one", "one"]);
		expect(await readFile(saved, "utf8")).toBe("one\n");
		expect((await stat(saved)).mode & 0o777).toBe(0o600);
		expect(await readFile(join(dir, "mine"), "utf8")).toBe("mine");
		expect((await readdir(dir)).sort()).toEqual(["mine", "token"]);
		server.close();
	});
});
