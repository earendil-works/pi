// Chord v2's plugins component (`@earendil-works/chord/plugins`; slices 7c, 12): plugin directories and single-file
// plugins found, built into scripts checked against the app's API, evaluated, loaded and reloaded per plugin, watched,
// rolled out and installed, and a plugin tested alone. Node-only (`fs`, esbuild, `vm`); esbuild is an optional peer
// dependency, imported only here. `esbuildBuild` is esbuild's `build`, counted: an app that loads Chord builds through
// it, since Chord stops esbuild's one service of the process once idle.

export { esbuildBuild } from "../esbuild.ts";
export type { BaseInputs } from "./base-inputs.ts";
export {
	type AppApi,
	type BuildInput,
	type BuildOptions,
	type BuiltFacet,
	buildFacet,
	type PackageAnswer,
	type PackageAsked,
} from "./build.ts";
export { type CachedScript, CodeCache } from "./code-cache.ts";
export {
	type Discovery,
	type DiscoveryOptions,
	type DiscoveryProblem,
	discoverPlugins,
	type ExcludedPlugin,
	type NameClaim,
	type Plugin,
	type PluginChoice,
	type PluginRoot,
	type PluginsDiscovery,
	packageHashOf,
	type ShadowedPlugin,
} from "./discover.ts";
export { type BuiltScript, type EvaluateOptions, evaluateFacet, type HostPackages, pluginFile } from "./evaluate.ts";
export { FacetCache, type FacetCacheOptions } from "./facet-cache.ts";
export { HostExports, type HostResolution } from "./host-exports.ts";
export {
	type FetchOptions,
	FetchRefused,
	fetchPlugin,
	type InstallOptions,
	type InstallPluginOptions,
	installDependencies,
	installPlugin,
	type PluginSource,
} from "./install.ts";
export { type InstalledPackage, installedPackage } from "./installed-package.ts";
export {
	type AcceptInstall,
	type AppliedChanges,
	type Built,
	createPlugins,
	type KindDefinition,
	type Plugins,
	type PluginsError,
	type PluginsOptions,
	type RolloutHost,
	type RolloutResult,
	type RolloutStep,
} from "./plugins.ts";
export {
	buildFailure,
	createPluginRuntime,
	PluginError,
	type PluginRuntime,
	type PluginScript,
	type RuntimeLoad,
	type RuntimeOptions,
} from "./runtime.ts";
export { mapStack } from "./stack.ts";
export { type TestedPlugin, type TestPluginOptions, testPlugin } from "./testing.ts";
export type { PluginsState } from "./watcher.ts";
