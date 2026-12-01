// What each of p4's entry points exports at run time, pinned (target-api.md §2, decided in D101): `/v1` re-exports
// Chord's whole plugin surface, `/v1/server` Chord's HTTP surface and `/v1/web` Chord's React bindings, each beside
// p4's own names listed here exactly. An item that adds a name to an entry point (the things layer's `defineThing`, a
// built-in plugin's kind) adds it to this list in the same change, so every promise the API makes is a deliberate one.
// Types leave no trace at run time. The things layer (ERNDL-1244) adds its shared names and kinds, its server objects
// and helpers, its page hooks and `thingHarness`; ERNDL-1346 its interfaces' (`defineInterface`, `thingInterface`,
// `thingAs`, the interface-wide parts, headings and views); ERNDL-1391 moves `checkValue` to `/v1` (`/v1/server` keeps
// it) and adds the icons Max roam uses to `/v1/web`. `api.test.ts` pins the module graphs (`/v1` holds no Node module, a
// worker never reaches `/v1/server`); the bases' file lists (`bases.test.ts`, with the base change detection) pin each
// base's files.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import * as chord from "@earendil-works/chord";
import * as http from "@earendil-works/chord/http";
import * as react from "@earendil-works/chord/react";
import * as v1 from "@earendil-works/p4/v1";
import * as server from "@earendil-works/p4/v1/server";
import * as testing from "@earendil-works/p4/v1/testing";
import * as web from "@earendil-works/p4/v1/web";
import * as worker from "@earendil-works/p4/v1/worker";

/** `module`'s exported names that none of `surfaces` exports, sorted. */
function own(module: object, ...surfaces: readonly object[]): string[] {
	return Object.keys(module)
		.filter((name) => !surfaces.some((surface) => name in surface))
		.sort();
}

/** The names of `surface` that `module` lacks. */
function missing(module: object, surface: object): string[] {
	return Object.keys(surface).filter((name) => !(name in module));
}

describe("the entry points", () => {
	it("`/v1`: Chord's whole plugin surface, and p4's own names", () => {
		assert.deepEqual(missing(v1, chord), []);
		// Chord's names target §2 promises by name (re-exported, not p4's own): times in the reader's language.
		assert.equal(typeof v1.formatTime, "function");
		assert.deepEqual(own(v1, chord), [
			"ATTENTION",
			"AppliedHost",
			"ApplyRecord",
			"ArchivedMark",
			"BACKGROUND_CONTEXT",
			"BaseComparison",
			"Caller",
			"Cell",
			"CellValue",
			"ChildRow",
			"ChildRowOrder",
			"ChildrenList",
			"Column",
			"ControlPlugins",
			"ConversationKey",
			"FailedPlugin",
			"Group",
			"HomeDefault",
			"HostFailures",
			"LINK_PROTOCOL",
			"Line",
			"LineOrder",
			"LinkableList",
			"Locate",
			"LocateAnswer",
			"Location",
			"MAIN_CONVERSATION",
			"MAKE_ANY",
			"ManagedRow",
			"ManagedRowOrder",
			"ManagedThingsList",
			"ModelChoice",
			"MyMarks",
			"MySignIn",
			"MySignIns",
			"NotesKind",
			"Origin",
			"P4Principal",
			"Party",
			"PartyRow",
			"PartyRowOrder",
			"PeopleList",
			"Pi",
			"PickerList",
			"PickerRow",
			"PickerRowOrder",
			"Plain",
			"PluginMarks",
			"PluginRow",
			"ProblemRow",
			"QUERY_MAX",
			"RootsList",
			"RunningHost",
			"SIGN_IN_STORAGE",
			"SIGN_OUT_PATH",
			"Server",
			"ServerBase",
			"Session",
			"Source",
			"TOKEN_PROTOCOL",
			"ThingListRow",
			"ThingRowOrder",
			"ThingsList",
			"ThinkingLevel",
			"VIEW_ID_PATTERN",
			"WhoMay",
			"Workspace",
			"checkValue",
			"contribute",
			"conversationId",
			"conversationKey",
			"defineInterface",
			"defineMark",
			"defineSummary",
			"defineThing",
			"defineWorkspace",
			"evolveInterface",
			"failingPlugins",
			"makeTick",
			"mayMake",
			"partyKey",
			"pluginState",
			"reportError",
			"sourceKey",
			"until",
			"withAbortSignal",
			"withCancel",
			"withTicks",
		]);
	});

	it("`/v1/server`: Chord's HTTP surface, and p4's own names", () => {
		assert.deepEqual(missing(server, http), []);
		assert.deepEqual(own(server, http), [
			"AGENTS",
			"FileSystemSyncRemote",
			"LinkOpened",
			"OneThing",
			"OwnerAccess",
			"People",
			"SYNC_PROTOCOL",
			"ServerCommands",
			"ServerRuntime",
			"SessionAgent",
			"SignInFlow",
			"SignInProviders",
			"SignIns",
			"Things",
			"WorkerRunnerWraps",
			"WorkerRunners",
			"abortWhenLost",
			"admitOwner",
			"callerKey",
			"callerOf",
			"checkValue",
			"clearStaleLock",
			"crossed",
			"crossedReport",
			"givesTo",
			"hashToken",
			"isJsonValue",
			"makeThing",
			"makeWorkspace",
			"matchesHash",
			"newToken",
			"processLock",
			"runsAll",
			"sameStart",
			"serveMarks",
			"setRowFacts",
			"startSetOf",
			"thingAs",
			"thingInterface",
			"thingServer",
			"uncrossed",
			"uncrossedReport",
			"workerControl",
			"workerMessage",
			"workspaceServer",
		]);
	});

	it("`/v1/worker`: the worker's base registries, the harness's, Durable's, code mode's and pi-ai's worker surface, Chord's sync uploads", () => {
		assert.deepEqual(own(worker), [
			"AgentDoc",
			"AssistantEntry",
			"CODEMODE_TOOL_NAME",
			"CodemodeSandbox",
			"CompactionTask",
			"FileSyncStateStore",
			"FlushScheduler",
			"GenerationTask",
			"Harness",
			"HarnessPlugins",
			"HarnessSettings",
			"HeldThings",
			"InterfaceHarnessParts",
			"LiveDoc",
			"NodeExecutionEnv",
			"ROOT_CONVERSATION_ID",
			"SessionHarness",
			"SessionSettings",
			"StoreStorage",
			"ThingHarnessParts",
			"ToolTask",
			"WorkerBusy",
			"WorkerRuntime",
			"againWhen",
			"chord",
			"clampThinkingLevel",
			"configure",
			"createCodemodeExtension",
			"createCodingTools",
			"createFitImagesExtension",
			"createModels",
			"createRegistry",
			"defineDoc",
			"defineExtension",
			"defineTask",
			"defineTool",
			"fauxAssistantMessage",
			"fauxProvider",
			"fauxText",
			"fauxToolCall",
			"hook",
			"lazyStream",
			"makeAsAgent",
			"section",
			"thingHarness",
			"uploadSession",
			"withChordHost",
		]);
	});

	it("`/v1/web`: Chord's React bindings, the page's registries and route, the components' tokens, the icons", () => {
		assert.deepEqual(missing(web, react), []);
		// Chord's names target §2 promises by name: a reference's events while a component is mounted.
		assert.equal(typeof web.useEvents, "function");
		const names = own(web, react);
		assert.deepEqual(
			names.filter((name) => !name.endsWith("Icon")),
			[
				"AddThing",
				"Components",
				"FromLabel",
				"HELD_LINGER_CAP",
				"HELD_LINGER_MS",
				"HostedView",
				"InHostedView",
				"Invite",
				"KindMake",
				"ManageDialog",
				"PageConnection",
				"PageHolds",
				"PageRoot",
				"PageView",
				"PaneLayout",
				"Settings",
				"SettingsButton",
				"ShareAndTicks",
				"SheetFrame",
				"ThingPart",
				"TopBarSlot",
				"ViewHostProvider",
				"WhatIsHere",
				"WhoIsHere",
				"WorkspaceSwitcher",
				"activatePane",
				"closePanes",
				"componentOf",
				"composeAppEntries",
				"createPortal",
				"defineComponent",
				"groupOf",
				"groupView",
				"groupsOf",
				"headingOf",
				"homePath",
				"homeView",
				"interfaceHeading",
				"interfaceViews",
				"keepPanes",
				"navigate",
				"openPane",
				"pageHold",
				"pageSignIn",
				"paneTree",
				"panesOf",
				"parsePaneTree",
				"personView",
				"pluginTitle",
				"redirect",
				"sameTree",
				"signOut",
				"startPageHistory",
				"startPaneDrag",
				"targetPath",
				"thingPage",
				"useAction",
				"useAgentName",
				"useChildren",
				"useComponent",
				"useErrorText",
				"useGroup",
				"useHeld",
				"useHeldOutcome",
				"useHostedRoute",
				"useHostedView",
				"useInheritedApp",
				"useLinkable",
				"useLocate",
				"useMakeIn",
				"useManagedThings",
				"useMe",
				"useMessageText",
				"useNames",
				"useNarrowViewport",
				"useOpenWorkspace",
				"usePageView",
				"usePicker",
				"usePopup",
				"useRoots",
				"useRoute",
				"useScreenId",
				"useSheet",
				"useStoredGrid",
				"useThing",
				"useThingAs",
				"useThings",
				"useViewChoices",
				"useViewHost",
				"useViewOrder",
				"useWhoMay",
				"useWorkspace",
				"useWorkspacePeople",
				"workspacePage",
				"workspaceView",
			],
		);
		// Decision 167's additions among them.
		for (const icon of ["ComputerIcon", "CloudIcon", "KeyIcon", "HowToVoteIcon"])
			assert.ok(names.includes(icon), icon);
		// ERNDL-1391's, the icons Max roam uses (p3's).
		for (const icon of [
			"ArrowDownwardIcon",
			"ArrowUpwardIcon",
			"AutoAwesomeIcon",
			"AutorenewIcon",
			"ChatBubbleIcon",
			"CloseSmallIcon",
			"CompressIcon",
			"DockToRightIcon",
			"DraftIcon",
			"EditSquareIcon",
			"ForumIcon",
			"LanIcon",
			"MoveUpIcon",
			"ReplyIcon",
			"RestartAltIcon",
			"ShapesIcon",
			"StepsIcon",
			"StopCircleIcon",
			"UploadFileIcon",
		])
			assert.ok(names.includes(icon), icon);
		assert.equal(names.filter((name) => name.endsWith("Icon")).length, 67);
	});

	it("`/v1/testing`: the plugin tier, the test server, a root's worker scripts and the browser driver", () => {
		assert.deepEqual(own(testing), [
			"BROWSER_SKIP",
			"Browser",
			"DESKTOP",
			"PHONE",
			"SHOTS",
			"openPage",
			"testPlugin",
			"testServer",
			"workerScripts",
		]);
	});
});
