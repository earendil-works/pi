// The test model provider's parts (`/v1/testing`'s `TEST_MODEL_PROVIDER` plugin) for the built-in plugins' tests that
// load its facets as modules or build on its kind, its models and its scripted request code.

export { FAUX_MODELS, FauxModelProvider } from "../src/api/v1/testing/faux-model-provider/contract.ts";
export { default as fauxServer } from "../src/api/v1/testing/faux-model-provider/server.ts";
export { default as fauxWorker, scripted } from "../src/api/v1/testing/faux-model-provider/worker.ts";
