// `check` and the reports of the config reader (`src/config/config-reader.ts`, `check`): it waits within one deadline
// until every file is quiet (no observation or settle under way) and every reporter reported its current generation,
// joins a file that changes meanwhile, and judges and projects in one step: a report for a generation the settle is
// replacing never completes it (the malformed edit's result is answered); a file edited during the wait is checked on
// its new generation; a file never read stays in the deadline's answer with its reporters pending; a withdrawn
// declaration wakes the wait. A report's keeping per generation is `publisher.test.ts`'s; a reporter's part of
// `pi.json` is `pi-config.test.ts`'s; a pending reporter at the deadline, `config-reader.test.ts`'s.

import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it, type TestContext } from "node:test";
import { withAbortSignal } from "@earendil-works/chord/context";
import { BACKGROUND_CONTEXT as context, map, unknown } from "@earendil-works/pi-roam/v1";
import { defineConfigFile } from "@earendil-works/pi-roam/v1/server";
import { within } from "@earendil-works/pi-roam/v1/testing";
import type { PluginPath } from "../../src/api/v1/shared/ids.ts";
import { ATTACH_DECLARED, CONFIG_FILE, type ConfigCheck } from "../../src/config/config-file.ts";
import { type ConfigReader, openConfig } from "../../src/config/config-reader.ts";
import { PI_CONFIG_REPORTER, PiConfigFile } from "../../src/config/pi-config.ts";
import { type ConfigPlaces, UNCHECKED } from "../../src/config/places.ts";
import { Publisher } from "../../src/config/publisher.ts";
import { type ConfigIo, NODE_IO } from "../../src/config/walk.ts";
import { WatchPlan } from "../../src/config/watch-plan.ts";
import { recording } from "../observer.ts";

/** A reader on a case's own folders (ownership unchecked), `pi.json` written `{}` first; closed after the case. */
async function opened(t: TestContext, io: ConfigIo = NODE_IO): Promise<{ reader: ConfigReader; pi: string }> {
	const root = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-config-check-")));
	t.after(() => rm(root, { recursive: true, force: true }));
	await mkdir(join(root, "config"));
	const pi = join(root, "config", "pi.json");
	await writeFile(pi, "{}");
	const at: ConfigPlaces = { configDir: join(root, "config"), pi: UNCHECKED, admin: { kind: "none" } };
	const opened = await openConfig(at, context, io);
	t.after(() => opened.reader.close());
	return { reader: opened.reader, pi };
}

/** Reports `pi.json`'s generation now for its reporters but the reader's own (`pi.config`): a running server's parts. */
function serverReports(reader: ConfigReader, generation = reader.piConfig.generation): void {
	for (const { id } of PiConfigFile[CONFIG_FILE].reporters) {
		if (id !== PI_CONFIG_REPORTER) reader.report(PiConfigFile.name, { generation, reporter: id, entries: [] });
	}
}

/** `check`'s answer once it gives one, kept; `undefined` while it waits. */
function answered(result: Promise<ConfigCheck>): { readonly now: () => ConfigCheck | undefined } {
	let answer: ConfigCheck | undefined;
	void result.then((now) => {
		answer = now;
	});
	return { now: () => answer };
}

/** Lets every pending promise reaction run. */
const turn = () => new Promise<void>((resolve) => setImmediate(resolve));

/** A file of a plugin's with one reporter, `slow`, that nothing reports unless the case does. */
const SLOW = defineConfigFile({
	name: "slow.json",
	format: "json",
	schema: map(unknown()),
	display: {},
	reporters: ["slow"],
});

describe("check", () => {
	// Astra, code review: the old generation's report, given while the settle of a syntax error ran, ended the check
	// clean (exit 0) though the file was about to be refused.
	it("answers the settled result, never a generation the settle is replacing", async (t) => {
		const { reader, pi } = await opened(t);
		const starting = reader.piConfig.generation;
		const waiting = Promise.withResolvers<void>();
		const onChange = Publisher.prototype.onChange;
		t.mock.method(Publisher.prototype, "onChange", function (this: Publisher, ...args: Parameters<typeof onChange>) {
			waiting.resolve();
			return onChange.apply(this, args);
		});
		const check = reader.check(context);
		const result = answered(check);
		// The check waits for the reports of the generation it read: only then does the malformed edit come.
		await waiting.promise;
		await writeFile(pi, "{");
		const observed = Promise.withResolvers<void>();
		const update = WatchPlan.prototype.update;
		t.mock.method(
			WatchPlan.prototype,
			"update",
			async function (this: WatchPlan<unknown>, ...args: Parameters<typeof update>) {
				const armed = await update.apply(this, args);
				observed.resolve();
				return armed;
			},
		);
		const settlement = reader.reconcile(context);
		await observed.promise;
		await turn();
		// The bad bytes seen, their settle armed: the old generation's reports come now.
		serverReports(reader, starting);
		await turn();
		assert.equal(result.now(), undefined, "no answer while the settle runs");
		await settlement;
		serverReports(reader);
		const done = await check;
		assert.equal(done.checked, true);
		assert.equal(
			done.files.find(({ name }) => name === "pi.json")?.problems[0]?.kind,
			"syntax",
			"the settled result",
		);
	});

	// Astra, code review: the verdict was taken from the first walk of the files, the answer from a later one.
	it("checks a file edited during the wait on its new generation", async (t) => {
		const { reader, pi } = await opened(t);
		reader.readAlso(SLOW);
		await reader.reconcile(context);
		serverReports(reader);
		const check = reader.check(context);
		const result = answered(check);
		await reader.reconcile(context);
		await writeFile(pi, '{ "port": 9999 }');
		await reader.reconcile(context);
		reader.report(SLOW.name, { generation: reader.state(SLOW)!.generation, reporter: "slow", entries: [] });
		await turn();
		assert.equal(result.now(), undefined, "pi.json's new generation has no reports yet");
		serverReports(reader);
		const done = await check;
		assert.equal(done.checked, true);
		const file = done.files.find(({ name }) => name === "pi.json");
		assert.deepEqual(file?.pending, [], "the answer is the generation the verdict is about");
	});

	it("keeps a file never read in the deadline's answer, its reporters pending", async (t) => {
		const gate = Promise.withResolvers<void>();
		t.after(() => gate.resolve());
		const io: ConfigIo = {
			...NODE_IO,
			read: async (path) => {
				if (path.endsWith("slow.json")) await gate.promise;
				return NODE_IO.read(path);
			},
		};
		const { reader, pi } = await opened(t, io);
		await writeFile(join(pi, "..", "slow.json"), "{}");
		serverReports(reader);
		reader.readAlso(SLOW);
		const short = await reader.check(withAbortSignal(AbortSignal.timeout(300), context));
		assert.equal(short.checked, false);
		assert.deepEqual(short.files.find(({ name }) => name === "slow.json")?.pending, ["slow"], "still there, pending");
	});

	// Astra, code review round 2: the reader's close emptied the declarations, and the check took none left as checked.
	it("ends unchecked when the reader closes while it waits", async (t) => {
		const { reader } = await opened(t);
		const waiting = Promise.withResolvers<void>();
		const onChange = Publisher.prototype.onChange;
		t.mock.method(Publisher.prototype, "onChange", function (this: Publisher, ...args: Parameters<typeof onChange>) {
			waiting.resolve();
			return onChange.apply(this, args);
		});
		const check = reader.check(context);
		await waiting.promise;
		reader.close();
		assert.equal((await check).checked, false, "a closed reader checked nothing");
	});

	// Astra, code review: a declaration withdrawn while the check waited for its report was waited for until the deadline.
	it("wakes when a declaration it waits for is withdrawn", async (t) => {
		const { reader } = await opened(t);
		serverReports(reader);
		await reader[ATTACH_DECLARED](SLOW, new Map([[SLOW.name, [{ token: SLOW, plugin: "acme" as PluginPath }]]]))(
			recording(),
			context,
		);
		const result = reader.check(within("the check after the withdrawal", context));
		await turn();
		reader[ATTACH_DECLARED](PiConfigFile, new Map());
		const done = await result;
		assert.equal(done.checked, true, "nothing left to wait for");
		assert.equal(
			done.files.some(({ name }) => name === SLOW.name),
			false,
		);
	});
});
