// Chord v2's client surfaces, the server side (`@earendil-works/chord/surfaces`; slice 11 §1, §4): the web surface
// (base bundle, plugin scripts, `WebScripts`, the page) and the terminal surface; the scan of a Node entry's base code
// in the same base child (`nodeBaseInputs`, `editedSince`: the app kit's record of the server's own code); a test
// harness's memo of base bundles and worker bases (`BuildMemo`); `applying`, a client host's reload as its client
// performs it (for code that reloads a client host itself: Chord's and an app's tests).

export { applying } from "../../surfaces/reloads.ts";
export { BuildMemo, type BuildMemoOptions } from "./build-memo.ts";
export { type BaseBundle, type BasePlatform, type BaseResolution, buildBase, processConditions } from "./bundle.ts";
export { editedSince, nodeBaseInputs } from "./node-base.ts";
export type { PagePosition } from "./script-positions.ts";
export type { ServedFile } from "./served.ts";
export type { SurfaceBuilt } from "./surface-build.ts";
export { TUI_PREFIX, type TuiStart, type TuiSurface, type TuiSurfaceOptions, tuiSurface } from "./tui.ts";
export {
	type PageAssets,
	pageBootstrap,
	pageScripts,
	WEB_PREFIX,
	type WebRoutesOptions,
	type WebSurface,
	type WebSurfaceOptions,
	webSurface,
} from "./web.ts";
