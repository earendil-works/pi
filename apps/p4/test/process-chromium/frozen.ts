// The process-Chromium test's file with a frozen Chromium (`test/browser.test.ts` runs it under `node --test`, its
// CHROMIUM_BIN `chromium.sh` recording launches): its case opens and closes a page, then stops Chromium's browser process
// (SIGSTOP), its socket left open; the file's last hook asks Chromium to close, which never answers. The stop's signals
// must end the process anyway. Prints the frozen process's pid for the test to kill.

import { readdir, readFile } from "node:fs/promises";
import { it } from "node:test";
import { Browser } from "@earendil-works/p4/v1/testing";

/** The pid of the browser process (no `--type=`) of the Chromium on `profile`, from the host's process list. */
async function browserProcess(profile: string): Promise<number> {
	for (const pid of await readdir("/proc")) {
		const args = await readFile(`/proc/${pid}/cmdline`, "utf8").catch(() => "");
		const parts = args.split("\0");
		if (parts.includes(`--user-data-dir=${profile}`) && !parts.some((part) => part.startsWith("--type="))) {
			if (parts[0]!.endsWith("chrome") || parts[0]!.endsWith("headless_shell")) return Number(pid);
		}
	}
	throw new Error(`no browser process on ${profile}`);
}

it("leaves a frozen Chromium behind its last page", async () => {
	const page = await Browser.start();
	await page.close();
	const launch = (await readFile(process.env.P4_CHROMIUM_LAUNCHES!, "utf8")).trim().split("\n")[0]!;
	const profile = /--user-data-dir=(\S+)/.exec(launch)![1]!;
	const pid = await browserProcess(profile);
	process.kill(pid, "SIGSTOP");
	console.log(`frozen ${pid}`);
});
