// The mutation check (testing.md rule 12; `test/mutate.ts`) for the coding app's rules: the project's fixed Defaults
// from its make input and the nearest defaults (its one thing), the machine rule at its make, the main area by focus (a
// thing with no view its Settings face), the rail kept while the page loads, an archived focus shown in the app, an
// open dropped at its entry's first departure, an app kept only at the address it drew, the drawer closed on widening,
// the registry's slot rule and header order, the read mark written by the frame with the rise refusal taken as done,
// the frame's Quote into its composer and neither a Quote nor a composer without Send, code mode's card with its
// result, a part contributed twice kept once, the session's area (ERNDL-1314: the placement rule, a drag's last group,
// the agent's open moving no history, a phone's Back to Chat, a session met archived dropping its stored area, a
// one-view pane's one tab, the transcript alone under its one tab), a picked machine kept when its row goes, the
// project's make form; and ERNDL-1503 step 4b's ("4b ..."): the rail's model (levels, things, switches, links under
// Opens with, the menu table, + New and ⚙), the registries' composition, the settings sheet's model (levels, claims,
// override sections, an unknown section), the route's section id, the starter pass, the rail's
// root at home, the sheet's route moves, the rail's holds and its rows' cost; ERNDL-1438's: a folder picked fills
// the project's field, This device left out of its input and listed once; and ERNDL-1659's: a view placed grouped
// with its own tabs, the pending tab's place taken by the next pending view, a side entry only `open` opens not in the
// "+" menu; and the "+" menu's: a pick placed from its group, an entry with one tab offered only while it isn't open. A
// rail dialog keeping its row's levels held has no rule: an unused reference lingers 30 s (`HELD_LINGER_MS`), so a
// dialog's call made in that time can't tell held from lingering on either tier without a sleep (ERNDL-1768). Run
// by hand (the
// page rules with `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`), not by `npm test`:
//   node --conditions=source --disable-warning=ExperimentalWarning plugins/coding/test/mutations.ts

import { type Mutation, mutate } from "../../../test/mutate.ts";

const C = "plugins/coding";
const PROJECT = [`${C}/test/project.test.ts`];
const APP = [`${C}/test/coding-app.test.ts`];
const APP_STAND_INS = [`${C}/test/coding-app.stand-ins.test.tsx`];
const FRAME = [`${C}/test/session-frame.test.ts`];
const FRAME_STAND_INS = [`${C}/test/session-frame.stand-ins.test.tsx`];
const AREA_GRID = [`${C}/test/area-grid.test.ts`];
const AREA = [`${C}/test/session-area.test.ts`];
const STRIP = [`${C}/test/session-strip.test.ts`];
const STRIP_STAND_INS = [`${C}/test/session-strip.stand-ins.test.tsx`];
const MODEL = [`${C}/test/rail-model.test.ts`];
/** Where a group's band begins to draw (`TabBar`'s return). */
const BAND = '\tconst insert = <span className={styles.insert} data-pane-insert="" />;';

/** The mutations, one per rule. */
const MUTATIONS: readonly Mutation[] = [
	{
		rule: "a picked machine whose row went stays picked, never This device",
		file: `${C}/project-make.tsx`,
		find: "\t\t\t\t\t\t\t\tmachine: location.machine,\n",
		replace: "\t\t\t\t\t\t\t\tmachine: undefined,\n",
		tests: [`${C}/test/project-make.test.ts`],
		fails: "a gone machine's project was made on This device",
	},
	{
		rule: "the project's Defaults are fixed",
		file: `${C}/project.ts`,
		find: "input: { defaults }, fixed: true }",
		replace: "input: { defaults }, fixed: false }",
		tests: PROJECT,
	},
	{
		rule: "a new project comes with its Session defaults alone",
		file: `${C}/project.ts`,
		find: "input: { defaults }, fixed: true }],",
		replace:
			"input: { defaults }, fixed: true }, " +
			'{ kind: (await import("@earendil-works/p4/v1")).InstructionsKind, name: "Rules", input: {}, fixed: false }],',
		tests: PROJECT,
		fails: "a new project comes with its Session defaults alone",
	},
	{
		rule: "the project's Defaults start in its folder",
		file: `${C}/project.ts`,
		find: "location: await placedLocation(parent, { machine, folder: input.folder }, ctx),",
		replace: 'location: { machine, folder: "/" },',
		tests: PROJECT,
	},
	{
		rule: "a model left out is the nearest defaults'",
		file: `${C}/project.ts`,
		find: "input.model !== undefined ? input.model : above.model",
		replace: "input.model ?? null",
		tests: PROJECT,
	},
	{
		rule: "shared is the nearest defaults'",
		file: `${C}/project.ts`,
		find: "shared: above.shared,",
		replace: "shared: true,",
		tests: PROJECT,
	},
	{
		rule: "a maker who may not use the machine is refused at once",
		file: `${C}/project.ts`,
		find: 'if (caller.kind !== "server")',
		replace: "if (false)",
		tests: PROJECT,
	},
	{
		rule: "a session focus draws the session frame",
		file: `${C}/coding-app.tsx`,
		find: "if (session !== undefined) return <RoutedSessionFrame",
		replace: "if (false) return <RoutedSessionFrame",
		tests: APP_STAND_INS,
	},
	{
		rule: "a project focus draws the project kind's own view",
		file: `${C}/web.tsx`,
		find: 'views: [{ id: ProjectView, title: messages.message("projectView"), component: ProjectScreen }],',
		replace: "views: [],",
		tests: [`${C}/test/project-view.test.ts`],
	},
	{
		rule: "the rail stays drawn while the next address loads",
		file: "src/things/page-view.ts",
		find: 'page.kind === "loading" ||',
		replace: "",
		tests: [`${C}/test/rail-data.test.ts`],
	},
	{
		rule: "a target gone while shown goes up to the nearest place left, past every place gone with it",
		file: "src/things/page-view.ts",
		find: "setWalk({ route, at: at - 1 });",
		replace: "setWalk({ route, at: 0 });",
		tests: [`${C}/test/back-stack.test.ts`],
		fails: "a place whose ancestor is archived while shown goes up past every place gone with it",
	},
	{
		rule: "a start sent before the place's Defaults have loaded waits for them, never refused",
		file: `${C}/start-composer.tsx`,
		find: 'nearest.kind === "loading" || offered.kind === "loading" || kept.kind === "loading")',
		replace: 'offered.kind === "loading" || kept.kind === "loading")',
		tests: [`${C}/test/start-composer.stand-ins.test.tsx`],
		fails: "the send took the message",
	},
	// No rule for an app kept only at the address it drew (`page-view.ts`'s `drawsAt`): a target gone while shown takes
	// the page up at once, so another app at that address is never seen kept (an archived focus goes up: the rule above).
	// No rule for an open dropped at the first departure from its entry (ERNDL-1744): an open never waits for its
	// target's path any more, it moves to the full or the arrival address at once.
	{
		rule: "widening the viewport closes the drawer",
		file: `${C}/app-frame.tsx`,
		find: "if (!narrow && drawerOpen) sheet.close();",
		replace: "",
		tests: [`${C}/test/app-frame.test.ts`],
	},
	{
		rule: "code mode's card shows the script's result",
		file: "plugins/transcript/script-detail.tsx",
		find: '{output === null ? null : <CodeSection label={t("output")} code={output} />}',
		replace: "null",
		tests: [`${C}/test/script-detail.test.tsx`],
		fails: "the script's output shows below its source",
	},
	{
		rule: "header items in plugin order",
		file: `${C}/session-parts.ts`,
		find: "header.push(entry);",
		replace: "header.unshift(entry);",
		tests: [`${C}/test/session-parts.test.ts`, ...FRAME_STAND_INS],
	},
	{
		rule: "the frame quotes an answer into its composer",
		file: `${C}/session-frame.tsx`,
		find: "(quoted: Quote) => composer.current?.quote(quoted)",
		replace: "() => undefined",
		tests: FRAME_STAND_INS,
	},
	{
		rule: "no composer of any kind for a reader who may not write",
		file: `${C}/session-frame.tsx`,
		find: "{writes && shown !== undefined ? (",
		replace: "{true && shown !== undefined ? (",
		tests: FRAME,
	},
	{
		rule: "no Quote for a reader who may not write",
		file: `${C}/session-frame.tsx`,
		find: "onQuote={writes ?",
		replace: "onQuote={true ?",
		tests: FRAME,
	},
	{
		rule: "the frame writes the read mark from what the transcript showed",
		file: `${C}/session-frame.tsx`,
		find: "onShown={subagent ? undefined : onShown}",
		replace: "onShown={undefined}",
		tests: FRAME,
	},
	{
		rule: "a read mark below the stored one is taken as done",
		file: "plugins/transcript/mark-read.ts",
		find: 'messageOf(failure)?.key === "markBelow")) throw failure;',
		replace: 'messageOf(failure)?.key === "nothing")) throw failure;',
		tests: FRAME,
	},
	{
		rule: "code mode's card counts the script's failed calls",
		file: "plugins/transcript/script-detail.tsx",
		find: '(nested) => nested.status === "error"',
		replace: "() => false",
		tests: [`${C}/test/script-detail.test.tsx`],
		fails: "the calls' count names the failed one",
	},
	{
		rule: "a focused thing with no view shows its Settings face in the app",
		file: `${C}/coding-app.tsx`,
		find: "<Settings manage={codingManage(target)} target={target} />",
		replace: "null",
		tests: APP_STAND_INS,
	},
	{
		rule: "the coding app's Settings face draws its own head with its way up",
		file: `${C}/coding-app.tsx`,
		find: "<Settings manage={codingManage(target)} target={target} />",
		replace: '<Settings manage={codingManage(target)} target={target} titled="host" />',
		tests: APP_STAND_INS,
		fails: "the face's own head names the session",
	},
	{
		rule: "a from-above Settings part offers no Save",
		file: "plugins/sessions/defaults-form.tsx",
		find: "const edit = readOnly ? undefined : held.can.edit;",
		replace: "const edit = held.can.edit;",
		tests: APP,
	},
	{
		rule: "a provider offering no model counts as no models",
		file: "plugins/providers/model-offer.ts",
		find: 'if (choice === null) return models.some((row) => row.models.length !== 0) ? "offered" : "none";',
		replace: 'if (choice === null) return models.length !== 0 ? "offered" : "none";',
		tests: [
			"plugins/providers/test/model-offer.test.ts",
			"plugins/providers/test/model-picker.test.ts",
			"plugins/transcript/test/composer.test.ts",
		],
	},
	{
		rule: "a choice with no models left still shows",
		file: "plugins/providers/model-picker.tsx",
		find: 'if (modelOffer(models, value) === "none" && onChange === undefined) {',
		replace: 'if (modelOffer(models, null) === "none" && onChange === undefined) {',
		tests: ["plugins/providers/test/model-picker.test.ts"],
	},
	{
		rule: "the phone's title bar leads with the ☰ opening the rail (the start screen's only control above the composer)",
		file: `${C}/app-frame.tsx`,
		find: 'data-coding-rail-open=""',
		replace: 'data-coding-rail-gone=""',
		tests: APP_STAND_INS,
		fails: "☰ leads the phone's bar",
	},
	{
		rule: "the phone's title bar: ☰ is a touch target",
		file: `${C}/coding.module.css`,
		find: "@media (width < 48rem) {\n\t.railOpen {",
		replace: "@media (width < 48rem) {\n\t.nothing {",
		tests: [`${C}/test/app-frame.test.ts`],
		fails: "touch targets in the phone's bar",
	},
	{
		rule: "the phone's drawer starts its content below an app window's controls",
		file: `${C}/coding.module.css`,
		find: "\t\tvar(--safe-area-inset-top, 0px),\n\t\tcalc(var(--titlebar-area-y, 0px) + var(--titlebar-area-height, 0px))\n\t);\n\tinline-size: min(20rem",
		replace: "\t\t0px\n\t);\n\tinline-size: min(20rem",
		tests: [`${C}/test/app-frame.test.ts`],
		fails: "the drawer's head below the window's controls",
	},
	{
		rule: "ERNDL-1186 the coding app fills the page's main area",
		file: `${C}/coding.module.css`,
		find: "\tflex: 1;\n\tmin-block-size: 0;\n}\n\n.sidebar",
		replace: "\tmin-block-size: 0;\n}\n\n.sidebar",
		tests: APP,
		fails: "the coding app fills the main area",
	},
	{
		rule: "the project's make form sends the model it shows, never leaves it to the server's nearest defaults",
		file: `${C}/project-make.tsx`,
		find: "\t\t\t\t\tmodel: shownModel,\n",
		replace: "\t\t\t\t\t...(model === undefined ? {} : { model }),\n",
		tests: [`${C}/test/project-make.test.ts`],
	},
	{
		rule: "the project's make form holds Make until the nearest readable defaults are known",
		file: `${C}/project-make.tsx`,
		find: '\t\t\tnearest.kind === "loading"\n\t\t\t\t? { kind: "waiting" }',
		replace: '\t\t\tfalse\n\t\t\t\t? { kind: "waiting" }',
		tests: [`${C}/test/project-make.test.ts`],
	},
	{
		rule: "a declared replacement wins whatever its place in plugin order",
		file: "src/web/components.ts",
		find: "return new Map([...plain, ...replacing]);",
		replace: "return new Map([...replacing, ...plain]);",
		tests: ["test/components.test.ts"],
		fails: "the override wins after its owner",
	},
	{
		rule: "a session part contributed twice is kept once",
		file: "plugins/transcript/session-parts.ts",
		find: "plugins: [taken, plugin] });\n\t\t\t\tcontinue;",
		replace: "plugins: [taken, plugin] });",
		tests: ["plugins/transcript/test/session-parts.test.ts"],
		fails: "each part once",
	},
	{
		rule: "a view placed grouped joins its entry's other tabs",
		file: `${C}/area-grid.ts`,
		find: "return groups.find((group) => group.tabs.some((tab) => sameEntry(grid.views[tab], view)));",
		replace: "return undefined;",
		tests: AREA_GRID,
		fails: "the files together",
	},
	{
		rule: "the next pending view takes the pending tab's place",
		file: `${C}/area-grid.ts`,
		find: 'if (options.tab === "pending" && into !== undefined) {',
		replace: "if (false) {",
		tests: AREA_GRID,
		fails: "the replaced view is no view of the area",
	},
	{
		rule: "ERNDL-1659: a side entry only `open` opens is not in the + menu",
		file: `${C}/session-parts.ts`,
		find: 'if (entry.opens === "menu") menu.push(entry);',
		replace: "menu.push(entry);",
		tests: [`${C}/test/session-parts.test.ts`],
		fails: "only an entry the menu opens is in it",
	},
	{
		rule: "a view picked from a group's + menu is placed from that group",
		file: `${C}/area-grid.ts`,
		find: "if (picked !== undefined) return openPicked({ ...grid, views, unseen }, pane, picked, options);",
		replace: "",
		tests: AREA_GRID,
		fails: "the picked group split",
	},
	{
		rule: "the + menu offers an entry with one tab only while it isn't open",
		file: `${C}/add-view.tsx`,
		find: 'return menu.filter((entry) => entry.tabs === "each" || !open.has(entry.part));',
		replace: "return menu;",
		tests: STRIP_STAND_INS,
		fails: "an entry with one tab is offered only while it isn't open",
	},
	{
		rule: "ERNDL-1314: a view opens into the group that last took one",
		file: `${C}/area-grid.ts`,
		find: "groups.find((group) => group.paneGroup === grid.lastThing) ??",
		replace: "",
		tests: AREA_GRID,
		fails: "the next view where the last one landed",
	},
	{
		rule: "ERNDL-1314: the first view splits off to the transcript's right, the transcript keeping 60 %",
		file: `${C}/area-grid.ts`,
		find: "return firstSplit(openPane(tree, pane, TRANSCRIPT));",
		replace: "return openPane(tree, pane, TRANSCRIPT);",
		tests: AREA_GRID,
		fails: "the transcript keeps 60 %",
	},
	{
		rule: "ERNDL-1314: an open without the focus leaves the focused group's shown tab",
		file: `${C}/area-grid.ts`,
		find: "options.focus || into.paneGroup !== options.focusedGroup",
		replace: "true",
		tests: AREA_GRID,
		fails: "the shown tab stays",
	},
	{
		rule: "ERNDL-1314: a view dragged into a group makes it the one that last took a view",
		file: `${C}/area-grid.ts`,
		find: "lastThing: moved ? into : grid.lastThing",
		replace: "lastThing: grid.lastThing",
		tests: AREA_GRID,
		fails: "the drop's group took the last view",
	},
	{
		rule: "ERNDL-1790: an edit applies to the whole stored area, a view the layout hides kept",
		file: `${C}/area-grid.ts`,
		find: "const tree = applyPaneEdit(grid.tree, edit);",
		replace:
			'const tree = applyPaneEdit(keepPanes(grid.tree, (pane) => pane === TRANSCRIPT || !pane.startsWith("side:")) ?? grid.tree, edit);',
		tests: AREA_GRID,
		fails: "terms kept",
	},
	{
		rule: "ERNDL-1314: an open without the focus moves no history",
		file: `${C}/area-moves.ts`,
		find: "	if (!focus) return;\n",
		replace: "",
		tests: AREA,
		fails: "no history step",
	},
	{
		rule: "ERNDL-1734: a press inside a view focuses it in place",
		file: `${C}/area-moves.ts`,
		find: 'else moveTo(latest.current, view, "replace");',
		replace: "else show(latest.current, view);",
		tests: AREA,
		fails: "a press that opens nothing: in place",
	},
	{
		rule: "ERNDL-1734: a pending view's own piece moves go to the route, composing with its focus",
		file: `${C}/area-moves.ts`,
		find: "if (pane !== focused && pane !== pending?.pane) {",
		replace: "if (pane !== focused) {",
		tests: AREA,
		fails: "the view's replace after the press",
	},
	{
		rule: "ERNDL-1314: on a phone a move between two views replaces, so Back lands on Chat",
		file: `${C}/area-moves.ts`,
		find: "const between = narrow && focused !== TRANSCRIPT && view !== undefined;",
		replace: "const between = false;",
		tests: STRIP_STAND_INS,
		fails: "a view to another: a replace",
	},
	{
		rule: "ERNDL-1314: a session met archived drops its stored area",
		file: `${C}/session-frame.tsx`,
		find: "if (denied) remove();",
		replace: "if (false) remove();",
		tests: [`${C}/test/session-area.stand-ins.test.tsx`],
		fails: "the stored area dropped",
	},
	{
		rule: "a phone's view chips keep a readable width, however many there are",
		file: `${C}/coding.module.css`,
		find: "\tflex: none;\n\tmin-inline-size: 5.5rem;",
		replace: "\tflex: 1 1 0;\n\tmin-inline-size: 0;",
		tests: STRIP,
		fails: "chips keep their min width",
	},
	{
		rule: "the shown chip scrolls into view when it changes",
		file: `${C}/session-strip.tsx`,
		find: "for (const chip of row.children) resized.observe(chip);\n\t\treturn () => resized.disconnect();",
		replace: "return () => resized.disconnect();",
		tests: STRIP,
		fails: "the shown chip is in view",
	},
	{
		rule: "ERNDL-1314: a pane of one view shows its one tab",
		file: "plugins/layout/tab-bar.tsx",
		find: BAND,
		replace: `\tif (shown.length === 1 && panes.get(shown[0]!)!.closable) return null;\n${BAND}`,
		tests: AREA,
		fails: "its one tab",
	},
	{
		rule: "the transcript alone shows its one tab",
		file: "plugins/layout/tab-bar.tsx",
		find: BAND,
		replace: `\tif (shown.length === 1 && !panes.get(shown[0]!)!.closable) return null;\n${BAND}`,
		tests: AREA,
		fails: "the transcript alone under its one tab",
	},
	{
		rule: "4b sessions aren't level places",
		file: `${C}/rail-model.ts`,
		find: ".filter((child) => child.kind !== SessionWorkspace.name)",
		replace: ".filter(() => true)",
		tests: MODEL,
	},
	{
		rule: "4b sessions newest first",
		file: `${C}/rail-model.ts`,
		find: ".sort((a, b) => touchedAt(b) - touchedAt(a))",
		replace: ".sort((a, b) => touchedAt(a) - touchedAt(b))",
		tests: MODEL,
	},
	{
		rule: "4b a level's rows are kept while its held level is",
		file: `${C}/rail-model.ts`,
		find: "\tif (kept !== undefined) return kept;\n",
		replace: "",
		tests: MODEL,
	},

	{
		rule: "4b things here and from above apart, the hidden ones apart",
		file: `${C}/rail-model.ts`,
		find: "const above = rows.filter((row) => row.from !== null && !row.hidden).map(rowOf);",
		replace: "const above = rows.filter((row) => row.from !== null).map(rowOf);",
		tests: MODEL,
	},
	{
		rule: "4b a dialog's late close leaves the next dialog open",
		file: `${C}/open-dialog.ts`,
		find: "return () => setDialog((open) => (open === which ? undefined : open));",
		replace: "return () => setDialog(undefined);",
		tests: [`${C}/test/open-dialog.test.ts`],
	},
	{
		rule: "4b a menu holds the levels its row needs while it is open",
		file: `${C}/rail-menu.tsx`,
		find: "const own = menus.source.useFacts(state.held ? levels.own : undefined);",
		replace: "const own = menus.source.useFacts(undefined);",
		tests: [`${C}/test/rail-view.stand-ins.test.tsx`],
	},

	{
		rule: "ERNDL-1592 a level lists its sessions, newest first, before its places",
		file: `${C}/rail-model.ts`,
		find: ".sort((a, b) => touchedAt(b) - touchedAt(a));",
		replace: ".sort((a, b) => touchedAt(a) - touchedAt(b));",
		tests: MODEL,
	},
	{
		rule: "ERNDL-1592 a level's things come after its sessions and places",
		file: `${C}/rail-sections.tsx`,
		find: "\t\t\t\t{level.places.map(item)}\n\t\t\t\t{model.showThings && held.present ? (\n\t\t\t\t\t<LevelThingRows model={model} path={held.path} workspace={level.workspace} />\n\t\t\t\t) : null}\n",
		replace:
			"\t\t\t\t{model.showThings && held.present ? (\n\t\t\t\t\t<LevelThingRows model={model} path={held.path} workspace={level.workspace} />\n\t\t\t\t) : null}\n\t\t\t\t{level.places.map(item)}\n",
		tests: [`${C}/test/rail-view.stand-ins.test.tsx`],
	},

	{
		rule: "4b a folded level's children are not followed: an open level its row holds watches them",
		file: `${C}/rail-data.tsx`,
		find: 'const hold = useWorkspace(workspace, INFO);\n\t\tconst held = hold.kind === "ready" ? hold.held : undefined;\n\t\t// Watched',
		replace:
			'const hold = useWorkspace(workspace, ["info", "children"]);\n\t\tconst held = hold.kind === "ready" ? hold.held : undefined;\n\t\t// Watched',
		tests: [`${C}/test/rail-data.test.ts`],
	},

	{
		rule: "4b a level's facts stay one object while what the rail reads of them stays",
		file: `${C}/rail-data.tsx`,
		find: "\t\t[kind, name, opensWith, present, makes, may],\n",
		replace: "\t\t[kind, name, opensWith, present, makes, may, info],\n",
		tests: [`${C}/test/rail-data.test.ts`],
	},

	{
		rule: "a place row's own Opens with names the app its tap opens",
		file: `${C}/rail-model.ts`,
		find: 'if (own?.kind !== "app" || inputs.apps?.byId.has(own.app) !== true) return undefined;',
		replace: 'if (own?.kind !== "app") return undefined;',
		tests: MODEL,
	},

	{
		rule: "a place row's mark reads its own facts",
		file: `${C}/rail-model.ts`,
		find: "const app = holdsOwn(row) ? ownApp(own?.opensWith ?? null, inputs) : undefined;",
		replace: "const app = holdsOwn(row) ? ownApp(null, inputs) : undefined;",
		tests: MODEL,
	},

	{
		rule: "a session or a thing below a place opening with another app stays in the app drawing the rail",
		file: `${C}/rail-model.ts`,
		find: "const away = row.workspaceKind === SessionWorkspace.name ? undefined : ownApp(own.opensWith, inputs);",
		replace: "const away = ownApp(own.opensWith, inputs);",
		tests: MODEL,
	},

	{
		rule: "4b a thing the reader only manages opens its Settings face",
		file: `${C}/rail-model.ts`,
		find: 'linkOf: (row) => inputs.links.href(targetOf(row), row.kind === "thing" && !row.letIn ? SETTINGS_FACE : undefined),',
		replace: "linkOf: (row) => inputs.links.href(targetOf(row)),",
		tests: MODEL,
	},

	{
		rule: "a row drags its mention only where its type is on the page",
		file: `${C}/rail-model.ts`,
		find: "return part !== undefined && inputs.mentionTypes?.has(part.type) ? part : undefined;",
		replace: "return part;",
		tests: MODEL,
	},
	{
		rule: "a session's row drags a session mention, not a workspace's",
		file: `${C}/rail-model.ts`,
		find: ": row.workspaceKind === SessionWorkspace.name\n\t\t\t\t? mentionPart(SessionMention",
		replace: ": false\n\t\t\t\t? mentionPart(SessionMention",
		tests: MODEL,
	},
	{
		rule: "a row's mention is kept per row",
		file: `${C}/rail-model.ts`,
		find: "\tif (known !== undefined) return known;\n",
		replace: "",
		tests: MODEL,
	},
	{
		rule: "a rail row's link drags its mention",
		file: `${C}/rail-row-view.tsx`,
		find: "dragMentions(event.dataTransfer, { from: row.workspace, mentions: [mention] }, address);",
		replace: "",
		tests: [`${C}/test/rail-view.stand-ins.test.tsx`],
	},

	{
		rule: "Open in Coding only where the row's tap leaves the coding app",
		file: `${C}/rail-model.ts`,
		find: "const shown = away === undefined ? undefined : appOf(CodingApp, inputs);",
		replace: "const shown = appOf(CodingApp, inputs);",
		tests: MODEL,
	},

	{
		rule: "a phone's × on the shown view shows the transcript",
		file: `${C}/area-moves.ts`,
		find: "const view = closed.focus === TRANSCRIPT || narrow ? undefined : closed.grid.views[closed.focus];",
		replace: "const view = closed.focus === TRANSCRIPT ? undefined : closed.grid.views[closed.focus];",
		tests: [`${C}/test/back-stack.stand-ins.test.tsx`],
	},
	{
		rule: "4b an inert row has no menu",
		file: `${C}/rail-model.ts`,
		find: 'if (row.kind === "workspace" && row.presence.kind === "inert") return NO_ITEMS;',
		replace: "",
		tests: MODEL,
	},
	{
		rule: "4b a session's menu waits for its own Workspace",
		file: `${C}/rail-model.ts`,
		find: 'if (own.kind === "loading" || (withParent && parent.kind === "loading")) return LOADING_MENU;',
		replace: 'if (own.kind === "loading") return NO_ITEMS;',
		tests: MODEL,
	},

	{
		rule: "4b Rename by the row's own tick",
		file: `${C}/rail-model.ts`,
		find: "if (rename !== undefined && row.workspaceKind !== Pi.name)",
		replace: "if (row.workspaceKind !== Pi.name)",
		tests: MODEL,
	},

	{
		rule: "4b Move, Archive and Remove by the parent's Move",
		file: `${C}/rail-model.ts`,
		find: "const move = isRoot ? undefined : parent?.may.move;",
		replace: "const move = isRoot ? undefined : own.may.move;",
		tests: MODEL,
	},

	{
		rule: "4b no Share on the root",
		file: `${C}/rail-model.ts`,
		find: "if (!isRoot && own.may.share)",
		replace: "if (own.may.share)",
		tests: MODEL,
	},
	{
		rule: "4b a thing the reader isn't let in on is never moved",
		file: `${C}/rail-model.ts`,
		find: "if (here && move !== undefined && !row.fixed && !row.kept && row.letIn)",
		replace: "if (here && move !== undefined && !row.fixed && !row.kept)",
		tests: MODEL,
	},

	{
		rule: "4b plugin items only where they apply",
		file: `${C}/rail-model.ts`,
		find: ".filter((action) => action.appliesTo === undefined || action.appliesTo(row))",
		replace: ".filter(() => true)",
		tests: MODEL,
	},

	{
		rule: "4b no ⚙ on a session",
		file: `${C}/rail-model.ts`,
		find: 'row.kind === "workspace" && row.presence.kind === "present" && row.workspaceKind !== SessionWorkspace.name\n\t\t\t\t? inputs.links.href(targetOf(row), SETTINGS_FACE)',
		replace:
			'row.kind === "workspace" && row.presence.kind === "present"\n\t\t\t\t? inputs.links.href(targetOf(row), SETTINGS_FACE)',
		tests: MODEL,
	},

	{
		rule: "4b a repeated id is reported and dropped",
		file: `${C}/registries.ts`,
		find: "if (taken === undefined) byId.set(entry.id, { entry, plugin });",
		replace: "byId.set(entry.id, { entry, plugin });",
		tests: [`${C}/test/registries.test.ts`],
	},
	{
		rule: "4b sections by order",
		file: `${C}/registries.ts`,
		find: ".sort((a, b) => a.order - b.order);",
		replace: ";",
		tests: [`${C}/test/registries.test.ts`],
	},
	{
		rule: "4b the first row look of a kind wins",
		file: `${C}/registries.ts`,
		find: "if (taken === undefined) byKind.set(row.kind, { row, plugin });",
		replace: "byKind.set(row.kind, { row, plugin });",
		tests: [`${C}/test/registries.test.ts`],
	},
	{
		rule: "4b Pi opens with the coding app once its Opens with is null",
		file: `${C}/starter.ts`,
		find: "if (info.opensWith === null)",
		replace: "if (true)",
		tests: [`${C}/test/starter.test.ts`],
	},
	{
		rule: "4b the starter's record stops later passes",
		file: `${C}/starter.ts`,
		find: "if ((await store.decided.one.page({ pi }, 1, ctx)).items.length > 0) return;",
		replace: "",
		tests: [`${C}/test/starter.test.ts`],
	},
	{
		rule: "4b the rail's root at home is Pi",
		file: `${C}/coding-app.tsx`,
		find: "const railRoot = root ?? path[0]?.workspace ?? piId;",
		replace: "const railRoot = root ?? path[0]?.workspace;",
		tests: APP_STAND_INS,
	},
	{
		rule: "4b a level's things are held only while it is expanded",
		file: `${C}/rail-sections.tsx`,
		find: '\tif (!model.folds(row) || opening === "folded") return null;\n',
		replace: "\tif (!model.folds(row)) return null;\n",
		tests: [`${C}/test/rail-data.stand-ins.test.tsx`],
	},

	{
		rule: "4b a row's line draws again only for its own change",
		file: `${C}/rail-row-view.tsx`,
		find: "const RowLine = memo(function RowLine({",
		replace: "const RowLine = (function RowLine({",
		tests: [`${C}/test/rail-data.test.ts`],
	},
	{
		rule: "the phone's drawer keeps the rail mounted while closed",
		file: `${C}/app-frame.tsx`,
		find: "<Drawer.Portal keepMounted>",
		replace: "<Drawer.Portal>",
		tests: [`${C}/test/rail-view.stand-ins.test.tsx`],
	},

	{
		rule: "ERNDL-1547: the agents' project make passes `private` on: Private in its make's commit when asked",
		file: `${C}/worker.ts`,
		find: "execute: async ({ workspace, name, ...input }, _api, context) => {",
		replace: "execute: async ({ workspace, name, private: _, ...input }, _api, context) => {",
		tests: [`${C}/test/worker.test.ts`],
		fails: "the project made Private in its make's commit",
	},
	{
		rule: "things-decisions 235: Hide on every thing from above, an override kind's too",
		file: `${C}/rail-model.ts`,
		find: "if (!here && hide !== undefined)",
		replace: "if (!here && hide !== undefined && row.hidden)",
		tests: MODEL,
	},
	{
		rule: "a tap in Things · N opens the thing in the session's area",
		file: `${C}/session-things.tsx`,
		find: 'if (target.kind === "thing" && side !== undefined) side.open(target.thing);',
		replace: "if (false) side.open(target.thing);",
		tests: [`${C}/test/open-area.stand-ins.test.tsx`],
		fails: "~thing/",
	},
	{
		rule: "a session's area: each conversation's is stored under its own key (ERNDL-1631)",
		file: `${C}/area-grid.ts`,
		find: "return conversation === null ? ",
		replace: "return true ? ",
		tests: AREA_GRID,
		fails: "pi.coding.session",
	},
	{
		rule: "the coding app's piece names a subagent's conversation (ERNDL-1631)",
		file: `${C}/app-route.ts`,
		find: 'if (inner.length === 0) return { value: { kind: "conversation", conversation }, inner: [] };',
		replace: "if (inner.length === 0) return undefined;",
		tests: [`${C}/test/app-route.test.ts`],
	},
	{
		rule: "ERNDL-1810: a first message already out is left to its answer when the start screen closes",
		file: `${C}/start-composer.tsx`,
		find: 'if (stage === "out") return;',
		replace: "",
		tests: [`${C}/test/start-send.test.ts`],
		fails: "the message not given back",
	},
	{
		rule: "ERNDL-1810: a kept session's location is shown read only until the retry",
		file: `${C}/start-composer.tsx`,
		find: 'kept.kind === "ready" ? (',
		replace: "false ? (",
		tests: [`${C}/test/start-retry.test.ts`],
		fails: '[data-sessions-location-words]")?.textContent.includes("p3")',
	},
	{
		rule: "ERNDL-1810: a session made in the kept one's stead works where the screen showed",
		file: `${C}/start-composer.tsx`,
		find: 'const at = kept.kind === "ready" ? { kept: kept.session, location: kept.location } : { kept: undefined };',
		replace: 'const at = { kept: kept.kind === "ready" ? kept.session : undefined };',
		tests: [`${C}/test/start-retry.test.ts`],
		fails: "made at Home, as the screen showed",
	},
	{
		rule: "ERNDL-1810: a kept session known gone is let go",
		file: `${C}/start-composer.tsx`,
		find: "if (gone !== undefined) setTried(",
		replace: "if (false) setTried(",
		tests: [`${C}/test/start-retry.test.ts`],
		fails: '[data-composer-state]") === null',
	},
	{
		rule: "ERNDL-1810: the composer's end ends every held-files send it started",
		file: "plugins/transcript/files-at-send.tsx",
		find: "for (const send of sends) send.composerEnded();",
		replace: "",
		tests: [`${C}/test/start-apply.test.ts`],
		fails: '[data-message]")?.textContent.includes("apply me") === true',
	},
	{
		rule: "ERNDL-1810: a late answer of an upload whose state is gone never brings it back",
		file: "plugins/transcript/uploads.ts",
		find: "if (gone()) {\n\t\t\t\t\tjobs.delete(id);\n\t\t\t\t\treturn settled();\n\t\t\t\t}",
		replace: "",
		tests: [`${C}/test/start-apply.test.ts`],
		fails: "nothing said",
	},
	{
		rule: "ERNDL-1810: a late answer of an upload whose state is gone lets go of its file",
		file: "plugins/transcript/uploads.ts",
		find: "if (gone()) {\n\t\t\t\t\tjobs.delete(id);\n\t\t\t\t\treturn settled();",
		replace: "if (gone()) {\n\t\t\t\t\treturn settled();",
		tests: [`${C}/test/start-apply.test.ts`],
		fails: "its file collected",
	},
	{
		rule: "ERNDL-1810: a late progress of an upload whose state is gone never brings it back",
		file: "plugins/transcript/uploads.ts",
		find: "if (abort.signal.aborted || gone()) return;",
		replace: "if (abort.signal.aborted) return;",
		tests: [`${C}/test/start-apply.test.ts`],
		fails: "nothing said",
	},
];

await mutate(MUTATIONS);
