// The process-Chromium test's file with a frozen Chromium (`test/browser.test.ts` runs it under `node --test`, its
// CHROMIUM_BIN `chromium.sh` recording launches): its case opens and closes a page, then stops Chromium's browser
// process (SIGSTOP), its socket left open; the file's last hook asks Chromium to close, which never answers. The stop's
// signals must end the process anyway. Prints the frozen process's pid for the test to kill.

import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { it } from "node:test";
import { Browser } from "@earendil-works/pi-roam/v1/testing";

/**
 * The pid of the browser process of the Chromium on `profile`, as Chromium says it over its browser socket (the one
 * `DevToolsActivePort` names; `SystemInfo.getProcessInfo` answers only there), whatever binary or wrapper runs it.
 */
async function browserProcess(profile: string): Promise<number> {
	const [port, path] = (await readFile(join(profile, "DevToolsActivePort"), "utf8")).split("\n");
	const socket = new WebSocket(`ws://127.0.0.1:${port}${path}`);
	await new Promise((resolve, reject) => {
		socket.addEventListener("open", resolve, { once: true });
		socket.addEventListener("error", reject, { once: true });
	});
	const answer = new Promise<{ result: { processInfo: { type: string; id: number }[] } }>((resolve) =>
		socket.addEventListener("message", (event) => resolve(JSON.parse(String(event.data))), { once: true }),
	);
	socket.send(JSON.stringify({ id: 1, method: "SystemInfo.getProcessInfo" }));
	const { result } = await answer;
	socket.close();
	return result.processInfo.find(({ type }) => type === "browser")!.id;
}

it("leaves a frozen Chromium behind its last page", async () => {
	const page = await Browser.start();
	await page.close();
	const launch = (await readFile(process.env.PI_ROAM_CHROMIUM_LAUNCHES!, "utf8")).trim().split("\n")[0]!;
	const profile = /--user-data-dir=(\S+)/.exec(launch)![1]!;
	const pid = await browserProcess(profile);
	process.kill(pid, "SIGSTOP");
	console.log(`frozen ${pid}`);
});
