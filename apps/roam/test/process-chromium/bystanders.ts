// The process-Chromium test's bystanders script (`test/browser.test.ts` runs it with plain Node): a page whose Chromium
// has two other processes naming paths beside its profile on their command lines, Node idling: one names the
// profile exactly (`--user-data-dir=<profile>`, as Chromium's helpers do), one a path that starts with it
// (`<profile>-other`). It closes the page, so its Chromium closes and its profile is removed, then prints how long
// that took and whether each bystander still runs: `closed <ms> exact <alive> other <alive>`, and stops them.

import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import { Browser } from "@earendil-works/pi-roam/v1/testing";

const browser = await Browser.start();
await browser.evaluate("1 + 1");
const launch = (await readFile(process.env.PI_ROAM_CHROMIUM_LAUNCHES!, "utf8")).trim();
const profile = /--user-data-dir=(\S+)/.exec(launch)![1]!;
const bystander = (path: string) =>
	spawn(process.execPath, ["-e", "setTimeout(() => {}, 60_000)", "--", `--user-data-dir=${path}`], {
		stdio: "ignore",
	});
const exact = bystander(profile);
const other = bystander(`${profile}-other`);
const started = Date.now();
await browser.close();
const closed = Date.now() - started;
/** Whether `child` still runs. */
const alive = (child: ReturnType<typeof bystander>) => child.exitCode === null && child.signalCode === null;
console.log(`closed ${closed} exact ${alive(exact)} other ${alive(other)}`);
exact.kill();
other.kill();
