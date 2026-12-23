// The bundle of a run's component test files, made once for all its processes (`scripts/test.ts`): most of what a bundle
// takes is what every file shares. It is served, and its files kept, until the runner disconnects. Where a file can't be
// bundled there is none: each process then bundles its own files and finds the one at fault (`run-in-page.ts`).

import { stop } from "esbuild";
import { bundleOf, type HandedBundle } from "../src/api/v1/testing/in-page/bundle.ts";

process.once("message", async (files: readonly string[]) => {
	try {
		const { folder, origin, files: parts, close } = await bundleOf(files);
		// Built: only its files are needed from here on.
		await stop();
		process.once("disconnect", () => void close());
		process.send!({ folder, origin, files: [...parts] } satisfies HandedBundle);
	} catch {
		await stop();
		process.disconnect();
	}
});
