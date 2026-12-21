// A worker plugin of the runner's tests (`runner.test.ts`, built by `workerScripts`): the worker's `process.disconnect`
// does nothing, so the worker gets no `disconnect` after its own host closed its link, as when a stalled server left a
// message half written (Node disconnects a channel only once the message it began to read arrived whole).

import { defineFacet } from "@earendil-works/pi-roam/v1";

export default defineFacet(() => {
	process.disconnect = () => {};
});
