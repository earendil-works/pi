// The slow close (plugins/runner/test/runner-e2e.test.ts, "a server's close"): a native opened after the runner's,
// so a server's close closes it first, which waits until the runner has no worker but failed ones: every worker's exit
// counted before the runner's own close begins, as on a loaded machine where the objects closed before the runner's
// take longer than a worker's exit.

import { contribute, defineFacet, plugin, until } from "@earendil-works/pi-roam/v1";
import { WorkerRunners } from "@earendil-works/pi-roam/v1/server";

const slowClose = plugin("slow-close");

export default defineFacet((host) => {
	contribute(host, slowClose.id("last"), (self) => {
		const runners = self.registry(WorkerRunners);
		self.open(
			async (context) => (await until(runners, (runner) => runner !== undefined, context))!,
			async (runner) => {
				// The runner has no watchable of its workers: its state is read again each turn until the exits counted.
				while (Object.values(runner.state()).some(({ status }) => status !== "failed")) {
					await new Promise((resolve) => setImmediate(resolve));
				}
			},
		);
	});
});
