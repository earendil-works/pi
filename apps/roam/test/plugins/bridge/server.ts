// A test plugin of the runner's end-to-end cases (`runner-e2e.test.ts`): a wrap (`WorkerRunnerWraps`) that adapts the
// link each start gives, as a wrap running workers elsewhere would: the route gets one end of a memory pair, whose
// messages and closes are carried to the runner's link and back, both ways (each side's close closes the other from its
// close listener). It keeps the start's `refused`, called on the runner's own `StartedWorker`, as the wrap's contract
// asks.

import { defineFacet, memoryLinkPair } from "@earendil-works/pi-roam/v1";
import { type StartedWorker, WorkerRunnerWraps } from "@earendil-works/pi-roam/v1/server";

export default defineFacet((_host, self) =>
	self.contribute(WorkerRunnerWraps, (inner) => ({
		start: async (address, ctx) => bridged(await inner.start(address, ctx)),
		stop: (id) => inner.stop(id),
		retry: (id) => inner.retry(id),
		remove: (id, context) => inner.remove(id, context),
		stored: (context) => inner.stored(context),
		state: () => inner.state(),
		pids: () => inner.pids(),
		reload: (ctx) => inner.reload(ctx),
	})),
);

/** `started` behind a memory pair: the route holds the pair's far end, the near end carries everything to its link. */
function bridged(started: StartedWorker): StartedWorker {
	const [far, near] = memoryLinkPair();
	near.onMessage((message) => started.link.send(message));
	started.link.onMessage((message) => near.send(message));
	near.onClose(() => started.link.close());
	started.link.onClose(() => near.close());
	return { link: far, refused: () => started.refused() };
}
