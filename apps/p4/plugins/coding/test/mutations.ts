// The mutation check (testing.md rule 12; `test/mutate.ts`) for the coding app's rules (ERNDL-1275, 1277, 1278): the
// project's fixed Defaults from its make input and the nearest defaults, the machine rule at its make, the main area by
// focus (a thing with no view its Settings face), the first-login condition, the rail's levels and sessions and their
// orders, inert rows as text, a level on the path opened and then kept, the rows' full-path address with the app kept,
// a level's own sort, the rail kept while the page loads, an archived focus shown in the app, the sheets' one make and
// their late makes, an open dropped at its entry's first departure, an app kept only at the address it drew, what
// counts as a Coding for the starter, the drawer closed on widening, the registry's slot rule and header order, the
// read mark written by the frame with the rise refusal taken as done, the frame's Quote into its composer and neither a
// Quote nor a composer without Send, code mode's card with its result, and the flat settings screens (ERNDL-1279: the
// gears in the app's piece, the phone start's, a hosted thing's its own Settings face, All settings, `~settings` on a
// thing, the effective thing, read-only from above and its drafts, Override here where none applies and its prefill,
// Use inherited's ticks, From above's Hide switches, the Adds, hidden providers, the picker with no models left), and
// a picked machine kept when its row goes.
// Run by hand (through `heavy.sh test`; the page rules with `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`), not by `npm
// test`:   node --conditions=source --disable-warning=ExperimentalWarning plugins/coding/test/mutations.ts

import { type Mutation, mutate } from "../../../test/mutate.ts";

const C = "plugins/coding";
const PROJECT = [`${C}/test/project.test.ts`];
const APP = [`${C}/test/coding-app.test.ts`];
const RAIL = [`${C}/test/rail.test.ts`];
const FRAME = [`${C}/test/session-frame.test.ts`];
const SCREEN = [`${C}/test/settings-screen.test.ts`];
const APPLIES = [`${C}/test/applies-here.test.ts`];
const READ_ONLY = [`${C}/test/read-only-defaults.test.ts`];
const FROM_ABOVE = [`${C}/test/context-list.test.ts`];
const SECTIONS = [`${C}/test/here-and-providers.test.ts`];

/** The mutations, one per rule. */
const MUTATIONS: readonly Mutation[] = [
	{
		rule: "a picked machine whose row went stays picked, never This device",
		file: `${C}/project-make.tsx`,
		find: "...(picked === undefined ? {} : { machine: picked.machine }),",
		replace: "...(picked === undefined || gone ? {} : { machine: picked.machine }),",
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
		rule: "the project's Defaults start in its folder",
		file: `${C}/project.ts`,
		find: "location: { machine, folder: input.folder },",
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
		find: "if (kind === SessionWorkspace.name)\n",
		replace: "if (false)\n",
		tests: APP,
	},
	{
		rule: "a project focus draws the project screen",
		file: `${C}/coding-app.tsx`,
		find: "if (kind === Project.name) return",
		replace: "if (false) return",
		tests: APP,
	},
	{
		rule: "the first-login ask shows only while no model reaches a new session",
		file: `${C}/first-login.tsx`,
		find: "rows.length > 0",
		replace: "rows.length >= 0",
		tests: APP,
	},
	{
		rule: "sessions aren't level rows",
		file: `${C}/rail-level.tsx`,
		find: "children.filter((row) => row.kind !== SessionWorkspace.name).sort(compareNames)",
		replace: "children.filter(() => true).sort(compareNames)",
		tests: RAIL,
	},
	{
		rule: "sessions newest first",
		file: `${C}/rail-level.tsx`,
		find: "return touchedAt(b) - touchedAt(a);",
		replace: "return touchedAt(a) - touchedAt(b);",
		tests: RAIL,
	},
	{
		rule: "an inert level row is text",
		file: `${C}/rail-level.tsx`,
		find: '{row.presence.kind === "inert" ? (',
		replace: "{false ? (",
		tests: RAIL,
	},
	{
		rule: "a level on the address's path opens when the path reaches it",
		file: `${C}/rail-tree.tsx`,
		find: "if (unseen.length > 0)",
		replace: "if (false)",
		tests: [`${C}/test/rail-cost.test.ts`, `${C}/test/rail-tree.test.ts`],
	},
	{
		rule: "leaving the path folds nothing",
		file: `${C}/rail-tree.tsx`,
		find: "opened.get(workspace) === true",
		replace: "opened.get(workspace) === true && path.some((row) => row.workspace === workspace)",
		tests: [`${C}/test/rail-tree.test.ts`],
	},
	{
		rule: "the rail stays drawn while the next address loads",
		file: "plugins/things/page-view.tsx",
		find: "return still ? <App page={kept.current!} /> : null;",
		replace: "return null;",
		tests: [`${C}/test/rail-tree.test.ts`],
	},
	{
		rule: "an archived focus stays in the app, which shows it Not available",
		file: "plugins/things/page-view.tsx",
		find: "return inApp && still ? <App page={kept.current!} /> : <NotAvailable />;",
		replace: "return <NotAvailable />;",
		tests: APP,
	},
	{
		rule: "one make at a time from a sheet",
		file: `${C}/project-make.tsx`,
		find: `const ready = folder.startsWith("/") && !blocked;`,
		replace: `const ready = folder.startsWith("/");`,
		tests: [`${C}/test/sheet-make.test.ts`],
	},
	{
		rule: "a make that finishes after its sheet closed moves nothing",
		file: `${C}/sheet-make.ts`,
		find: "if (current.current) navigate(path);",
		replace: "navigate(path);",
		tests: [`${C}/test/sheet-make.test.ts`],
	},
	{
		rule: "an open is dropped at the first departure from the entry it was asked from",
		file: "plugins/things/view-host.ts",
		find: `window.navigation.addEventListener("currententrychange", left, { signal: stop.signal });`,
		replace: "",
		tests: ["plugins/things/test/view-host.test.ts", `${C}/test/rail-active.test.ts`],
	},
	{
		rule: "an app is kept for its target only at the address it drew",
		file: "plugins/things/page-view.tsx",
		find: `if (route.face.kind !== "app" || route.face.app !== page.app.app) return false;`,
		replace: "",
		tests: ["plugins/things/test/page-view.test.ts"],
	},
	{
		rule: "a Coding below a removed workspace doesn't count",
		file: "plugins/things/store.ts",
		find: "if ((await standing(q, page.items, ctx)).length > 0) return true;",
		replace: "if (page.items.length > 0) return true;",
		tests: ["plugins/things/test/archive.test.ts", `${C}/test/starter.test.ts`],
	},
	{
		rule: "an archived Coding counts",
		file: "plugins/things/store.ts",
		find: ".where((w) => eq(w.kind, kind))",
		replace: ".where((w) => and(eq(w.kind, kind), eq(w.archivedAt, 0)))",
		tests: ["plugins/things/test/archive.test.ts", `${C}/test/starter.test.ts`],
	},
	{
		rule: "widening the viewport closes the drawer",
		file: `${C}/app-frame.tsx`,
		find: "if (!narrow && drawerOpen) sheet.close();",
		replace: "",
		tests: [`${C}/test/app-frame.test.ts`],
	},
	{
		rule: "a level sorts only when its own rows change",
		file: `${C}/rail-level.tsx`,
		find: "useMemo(() => children && sortedOf(children), [children])",
		replace: "children && sortedOf(children)",
		tests: [`${C}/test/rail-cost.test.ts`],
	},
	{
		rule: "code mode's card shows the script's result",
		file: "plugins/transcript/script-detail.tsx",
		find: "<CallResult call={call} />",
		replace: "",
		tests: ["plugins/transcript/test/codemode-card.test.ts"],
	},
	{
		rule: "a row's address keeps the app",
		file: `${C}/rail-row.tsx`,
		find: '{ kind: "workspace", workspace: row.workspace }, APP);',
		replace: '{ kind: "workspace", workspace: row.workspace });',
		tests: RAIL,
	},
	{
		rule: "the first transcript in plugin order is used",
		file: `${C}/session-parts.ts`,
		find: "transcript ??= entry.Transcript;",
		replace: "transcript = entry.Transcript;",
		tests: [`${C}/test/session-parts.test.ts`, ...FRAME],
	},
	{
		rule: "header items in plugin order",
		file: `${C}/session-parts.ts`,
		find: "header.push(entry);",
		replace: "header.unshift(entry);",
		tests: [`${C}/test/session-parts.test.ts`, ...FRAME],
	},
	{
		rule: "the frame quotes an answer into its composer",
		file: `${C}/session-frame.tsx`,
		find: "(quote) => composer.current?.quote(quote)",
		replace: "() => undefined",
		tests: FRAME,
	},
	{
		rule: "no composer of any kind for a reader who may not write",
		file: `${C}/session-frame.tsx`,
		find: "{writes ? <Composer",
		replace: "{true ? <Composer",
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
		find: "onShown={onShown}",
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
		tests: ["plugins/transcript/test/codemode-card.test.ts"],
	},
	{
		rule: "the gear opens the level's settings screen in the app's piece",
		file: `${C}/coding-app.tsx`,
		find: 'value={() => route.go("settings")}',
		replace: "value={() => {}}",
		tests: SCREEN,
	},
	{
		rule: "a focused thing with no view shows its Settings face in the app",
		file: `${C}/coding-app.tsx`,
		find: "<Settings target={target} />",
		replace: "null",
		tests: APP,
	},
	{
		rule: "a hosted thing's gear opens its own Settings face",
		file: `${C}/settings-gear.tsx`,
		find: 'host.openTarget(target, { kind: "settings" })',
		replace: 'host.openTarget({ kind: "workspace", workspace: target.workspace }, { kind: "settings" })',
		tests: SCREEN,
	},
	{
		rule: "what applies is the last row not hidden",
		file: `${C}/applies-here.tsx`,
		find: 'if (!row.hidden && kinds[row.kind]?.stacking === "nearest")',
		replace: 'if (kinds[row.kind]?.stacking === "nearest")',
		tests: APPLIES,
	},
	{
		rule: "a thing from above shows read-only",
		file: `${C}/applies-here.tsx`,
		find: "readOnly={!here}",
		replace: "readOnly={false}",
		tests: SCREEN,
	},
	{
		rule: "Override here needs Make",
		file: `${C}/applies-here.tsx`,
		find: "const override = !here && makes !== undefined && mayMake(makes, { name: kind });",
		replace: "const override = !here;",
		tests: APPLIES,
	},
	{
		rule: "Use inherited needs Link and a thing that isn't fixed",
		file: `${C}/applies-here.tsx`,
		find: 'here && !row.fixed && ws !== undefined ? withTicks(ws, "link") : undefined',
		replace: 'here && ws !== undefined ? withTicks(ws, "read") : undefined',
		tests: APPLIES,
	},
	{
		rule: "Override here starts from the values above",
		file: "plugins/sessions/defaults-form.tsx",
		find: "value={defaults ?? NEW_DEFAULTS}",
		replace: "value={NEW_DEFAULTS}",
		tests: APPLIES,
	},
	{
		rule: "a from-above Settings part offers no Save",
		file: "plugins/sessions/defaults-form.tsx",
		find: 'readOnly ? undefined : withTicks(ref, "edit")',
		replace: 'withTicks(ref, "edit")',
		tests: SCREEN,
	},
	{
		rule: "From above lists bare rows for a Hide holder",
		file: `${C}/context-list.tsx`,
		find: "[...listed].sort(compareNames)",
		replace: "listed.filter((row) => row.letIn).sort(compareNames)",
		tests: FROM_ABOVE,
	},
	{
		rule: "a Hide switch needs Hide",
		file: `${C}/context-list.tsx`,
		find: "disabled={hide === undefined}",
		replace: "disabled={false}",
		tests: APPLIES,
	},
	{
		rule: "Override here stays offered where none applies",
		file: `${C}/applies-here.tsx`,
		find: 'if (kinds[kind]?.stacking === "nearest" && !nearest.has(kind)) nearest.set(kind, undefined);',
		replace: "if (false) nearest.set(kind, undefined);",
		tests: APPLIES,
	},
	{
		rule: "a form turned read-only drops the unsaved edits",
		file: "plugins/sessions/defaults-form.tsx",
		find: 'key={edit === undefined ? "read" : "edit"}',
		replace: 'key="form"',
		tests: READ_ONLY,
	},
	{
		rule: "a provider offering no model counts as no models",
		file: "plugins/providers/model-picker.tsx",
		find: "const offered = models.some((row) => row.models.length !== 0);",
		replace: "const offered = models.length !== 0;",
		tests: READ_ONLY,
	},
	{
		rule: "a choice with no models left still shows",
		file: "plugins/providers/model-picker.tsx",
		find: "if (!offered && value === null)",
		replace: "if (!offered)",
		tests: READ_ONLY,
	},
	{
		rule: "the picker's sheet goes with the chip once nothing is left to pick",
		file: "plugins/providers/model-picker.tsx",
		find: "if (onChange === undefined || !offered) {",
		replace: "if (onChange === undefined) {",
		tests: READ_ONLY,
	},
	{
		rule: "the phone start shows Coding's gear above the rail",
		file: `${C}/app-frame.tsx`,
		find: "{startActions}",
		replace: "{null}",
		tests: SCREEN,
	},
	{
		rule: "a provider hidden at the level is not listed as reaching it",
		file: `${C}/model-providers.tsx`,
		find: "!row.hidden && row.implements === ModelProviderV1.name",
		replace: "row.implements === ModelProviderV1.name",
		tests: SECTIONS,
	},
	{
		rule: "Here's Add needs Make or Link",
		file: `${C}/here-things.tsx`,
		find: "(makes !== undefined && makes.length > 0) ||",
		replace: "true ||",
		tests: SECTIONS,
	},
	{
		rule: "Model providers' Add needs a provider kind to make or Link",
		file: `${C}/model-providers.tsx`,
		find: "makes?.some((name) => kinds[name]?.implements === ModelProviderV1.name) ||",
		replace: "true ||",
		tests: SECTIONS,
	},
	{
		rule: "All settings opens the level's Settings face",
		file: `${C}/settings-screen.tsx`,
		find: 'host.openTarget({ kind: "workspace", workspace: level }, { kind: "settings" })',
		replace: 'host.openTarget({ kind: "workspace", workspace: level })',
		tests: SCREEN,
	},
	{
		rule: "~settings on a thing falls back to the main area",
		file: `${C}/coding-app.tsx`,
		find: 'if (settings) route.replace("main");',
		replace: 'if (false) route.replace("main");',
		tests: SCREEN,
	},
	{
		rule: "ERNDL-1186 the coding app fills the page's main area",
		file: `${C}/coding.module.css`,
		find: "\tflex: 1;\n\tmin-block-size: 0;\n}\n\n.sidebar",
		replace: "\tmin-block-size: 0;\n}\n\n.sidebar",
		tests: APP,
		fails: "the coding app fills the main area",
	},
];

await mutate(MUTATIONS);
