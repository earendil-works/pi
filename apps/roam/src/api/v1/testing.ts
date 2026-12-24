// Pi Roam's API v1 for plugin tests (`@earendil-works/pi-roam/v1/testing`).
// A built-in and a third-party plugin test the same way, in the plugin's own `test/` folder: no plugin test imports
// the base or another plugin's files.

export type { TestedPlugin } from "@earendil-works/chord/plugins";
// The agents' places and things tools as a worker makes them for its session, for a test world assembling a harness.
export { placesTools } from "../../../plugins/harness/agent-tools.ts";
export type { ServerError } from "../../server.ts";
// The base's policy registry, for a test serving a host without the things plugin's own facet (a store's migration).
export { PolicySnapshots } from "../../things/contract.server.ts";
export { agentAsks } from "./testing/agent-asks.ts";
export { BROWSER_SKIP, Browser, DESKTOP, PHONE, SHOTS, type Viewport } from "./testing/browser.ts";
export { callAnswer, callsAnswer } from "./testing/faux-model-provider/contract.ts";
export { type HotSwapProbeOptions, type HotSwapReport, hotSwapProbe } from "./testing/hot-swap/probe.ts";
export { owner, person } from "./testing/identities.ts";
export { caseServer } from "./testing/in-page/case-server.ts";
export {
	type Holders,
	type KindPlugin,
	type KindServer,
	type KindServerHost,
	kindServer,
	refused,
	runTool,
	toolNames,
} from "./testing/kind-server.ts";
// The contract test kits of the interfaces plugins implement: a machine kind's connector, a model provider kind, a
// vault's key custody.
export { type MachineUnderTest, machineConnectorCases } from "./testing/machine-kit.ts";
export { type ModelProviderUnderTest, modelProviderCases } from "./testing/model-provider-kit.ts";
export { type OpenedPage, type OpenPageOptions, openPage, type PagePerson } from "./testing/open-page.ts";
export { type PageWorld, type PageWorldAs, pageWorld, type StoreWrites } from "./testing/page-world.ts";
export { Place } from "./testing/places/contract.ts";
export { builtInPlugin, type PluginFacetOptions, pluginFacet } from "./testing/plugin-facet.ts";
// A config reader for a test's own runtime that reads no config file (a test host's runtime carries one), and the
// declared config files served as the base serves them.
export { serveConfigFiles, standInConfig } from "./testing/test-config.ts";
export {
	type TestHarness,
	type TestHarnessOptions,
	type ToolResultText,
	testHarness,
} from "./testing/test-harness.ts";
export { ids, ROOT_CONVERSATION } from "./testing/test-ids.ts";
export { TEST_MODEL_PROVIDER, testModelProvider } from "./testing/test-model-provider.ts";
export { TEST_PLACES } from "./testing/test-places.ts";
export {
	type TestedFacet,
	type TestServer,
	type TestServerOptions,
	testPlugin,
	testServer,
	workerScripts,
} from "./testing/test-server.ts";
export {
	type GroupMemberNamed,
	type GroupMemberRow,
	type GroupRow,
	type PersonRow,
	type PlaceRow,
	type RoleRow,
	type SwitchRow,
	type TestThings,
	type ThingRow,
	thingsStore,
	type WorkspaceRow,
} from "./testing/things-store.ts";
export { type VaultUnderTest, vaultBackendCases } from "./testing/vault-kit.ts";
export { within } from "./testing/waits.ts";
// A target's full address, for a test opening a page there (pages link to targets with `useLinks`, by their ids).
export { targetPath } from "./web/route.ts";
