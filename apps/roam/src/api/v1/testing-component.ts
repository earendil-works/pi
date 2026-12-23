// Pi Roam's API v1 for a plugin's component tests (`@earendil-works/pi-roam/v1/testing/component`): a test file whose
// name ends in `.test.tsx` runs in a page of a real Chromium on a real server, each case with a page of its own
// (`componentPage`): `before()` and `after()` are refused there (docs/testing.md, "Component tests in a browser"). Run
// with `node --import @earendil-works/pi-roam/v1/testing/register --test "test/*.test.tsx"`. Only such a file imports it:
// its parts live in `testing/in-page/`.

export type { SentFrame, SentHold } from "./testing/frames.ts";
export {
	type CaseWorld,
	type ComponentPage,
	type ComponentPageOptions,
	closePage,
	componentPage,
	type Move,
	type Remote,
} from "./testing/in-page/component-page.tsx";
export type { MouseButton, Point } from "./testing/in-page/input.ts";
export type { HeldCall, PageCall, PageCalls } from "./testing/in-page/page-calls.ts";
export type { PageFrames } from "./testing/in-page/page-frames.ts";
export type { User } from "./testing/in-page/user.ts";
