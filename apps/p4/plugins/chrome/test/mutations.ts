// The mutation check (testing.md rule 9; `test/mutate.ts`) for the chrome's rules and the parts it brings with it (the
// sign-in plugin's `MySignIns` and sign-out route, the page's holds, `signOut`, `testServer`'s `leaveOut`, the hosted
// view's mark). Run by
// hand (through `heavy.sh test`, the browser cases with `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`), not by `npm test`:
//   node --conditions=source --disable-warning=ExperimentalWarning plugins/chrome/test/mutations.ts [--rule=<rule>...]

import { type Mutation, mutate } from "../../../test/mutate.ts";

const C = "plugins/chrome";

/** The mutations, one per rule the design names. */
const MUTATIONS: readonly Mutation[] = [
	{
		rule: "the chip: a failing plugin comes first",
		file: `${C}/chip-state.ts`,
		find: 'if (failingPlugins(failures).size > 0) return { kind: "failed" };',
		replace: "",
		tests: [`${C}/test/chip-state.test.ts`],
	},
	{
		rule: "the chip: changed base files need a restart",
		file: `${C}/chip-state.ts`,
		find: 'if (marks.base.length > 0) return { kind: "restart" };',
		replace: "",
		tests: [`${C}/test/chip-state.test.ts`],
	},
	{
		rule: "the chip: a plugin changed and needing install counts once",
		file: `${C}/chip-state.ts`,
		find: "const changed = new Set([...marks.dirty, ...marks.install]).size;",
		replace: "const changed = marks.dirty.length + marks.install.length;",
		tests: [`${C}/test/chip-state.test.ts`],
	},
	{
		rule: "the breadcrumb and the View menu are the top view's owner's",
		file: `${C}/frame.tsx`,
		find: 'const crumbs = useCrumbs(page.kind === "target" ? page.owner : undefined);',
		replace: 'const crumbs = useCrumbs(page.kind === "target" ? page.target : undefined);',
		tests: [`${C}/test/breadcrumb.test.ts`],
	},
	{
		rule: "the View menu: none with fewer than two choices",
		file: `${C}/view-menu.tsx`,
		find: "choices.length < 2",
		replace: "choices.length < 1",
		tests: [`${C}/test/view-menu.test.ts`],
	},
	{
		rule: "the switcher's roots are the page's list, not a history entry's",
		file: `${C}/workspace-switcher.tsx`,
		find: "const roots = useRoots({ screen: PAGE_SCREEN });",
		replace: "const roots = useRoots();",
		tests: [`${C}/test/workspace-switcher.test.ts`],
	},
	{
		rule: "the top bar's slot renders only into the open View sheet",
		file: `${C}/top-bar-slot.tsx`,
		find: "return hosted || target === null ? null : createPortal(children, target);",
		replace: "return hosted || target === null ? children : createPortal(children, target);",
		tests: [`${C}/test/top-bar-slot.test.ts`],
	},
	{
		rule: "a person who isn't an owner never holds control.plugins",
		file: `${C}/plugins-chip.tsx`,
		find: "useHeld(ControlPlugins, owner ? {} : undefined)",
		replace: "useHeld(ControlPlugins, me === undefined ? undefined : {})",
		tests: [`${C}/test/plugins-chip.test.ts`],
	},
	{
		rule: "a sign-out the server refuses rejects, the page signed in",
		file: "src/api/v1/sign-out.ts",
		find: "if (!response.ok && response.status !== 401) throw",
		replace: "if (false) throw",
		tests: [`${C}/test/account-menu.test.ts`],
	},
	{
		rule: "the sign-out route ends the request's own sign-in",
		file: "plugins/sign-in/sign-out.ts",
		find: "{ person: principal.id, id: principal.signIn }",
		replace: '{ person: principal.id, id: "another" }',
		tests: ["plugins/sign-in/test/sign-out.test.ts"],
	},
	{
		rule: "MySignIns is a person's own",
		file: "plugins/sign-in/mine.ts",
		find: 'if (principal.kind !== "person") throw forbidden("sign-in: `MySignIns` is a person\'s own");',
		replace: 'if (principal.kind === "server" && principal.kind !== "server") throw forbidden("x");',
		tests: ["plugins/sign-in/test/mine.test.ts"],
	},
	{
		rule: "MySignIns names the sign-in the caller is on",
		file: "plugins/sign-in/mine.ts",
		find: 'current: constant(principal.signIn ?? ""),',
		replace: 'current: constant(""),',
		tests: ["plugins/sign-in/test/mine.test.ts"],
	},
	{
		rule: "the page's holds are keyed by plugin and place",
		file: "plugins/things/page-holds.ts",
		// biome-ignore lint/suspicious/noTemplateCurlyInString: the source text searched for, a template literal there.
		find: "key: `${plugin}:${place}`",
		replace: "key: plugin",
		tests: ["plugins/things/test/page-holds.test.ts"],
	},
	{
		rule: "leaveOut leaves the named built-in plugins out",
		file: "src/api/v1/testing.ts",
		find: "if (!left.has(entry.name)) await symlink",
		replace: "await symlink",
		tests: ["test/testing.test.ts"],
	},
	{
		rule: "leaveOut refuses a name that is no built-in plugin",
		file: "src/api/v1/testing.ts",
		find: "if (unknown.length > 0) throw",
		replace: "if (unknown.length < 0) throw",
		tests: ["test/testing.test.ts"],
	},
	{
		rule: "Sign out ends the sign-in the page started with",
		file: "src/api/v1/sign-out.ts",
		find: "const token = sessionStorage.getItem(PAGE_SIGN_IN_STORAGE);",
		replace: "const token = localStorage.getItem(SIGN_IN_STORAGE);",
		tests: ["test/sign-out.test.ts"],
	},
	{
		rule: "the sign-out route refuses another authenticator's sign-in",
		file: "plugins/sign-in/sign-out.ts",
		find: "if (!issuedHere(principal)) {",
		replace: "if (false) {",
		tests: ["plugins/sign-in/test/sign-out.test.ts"],
	},
	{
		rule: "the sign-in plugin's mark survives a rebuild of the plugin",
		file: "plugins/sign-in/sign-ins.ts",
		find: 'Symbol.for("@earendil-works/p4-sign-in.issued")',
		replace: 'Symbol("@earendil-works/p4-sign-in.issued")',
		tests: ["plugins/sign-in/test/sign-out.test.ts"],
	},
	{
		rule: "the bearer path marks its principals",
		file: "plugins/sign-in/sign-ins.ts",
		find: "return principal === undefined ? undefined : issued(principal);",
		replace: "return principal;",
		tests: ["plugins/sign-in/test/sign-out.test.ts"],
	},
	{
		rule: "the URL-token path marks its principals",
		file: "plugins/sign-in/sign-ins.ts",
		find: "return issued(row.principal);",
		replace: "return row.principal;",
		tests: ["plugins/sign-in/test/sign-out.test.ts"],
	},
	{
		rule: "the sign-out route answers 204 for a sign-in a request just before ended",
		file: "plugins/sign-in/sign-out.ts",
		find: "await (await ctx.get(SignIns, {})).revoke({ person: principal.id, id: principal.signIn }, ctx);",
		replace:
			'if (!(await (await ctx.get(SignIns, {})).revoke({ person: principal.id, id: principal.signIn }, ctx))) throw forbidden("x");',
		tests: ["plugins/sign-in/test/sign-out.test.ts"],
	},
	{
		rule: "a refused sign-out is said as a refusal",
		file: `${C}/sign-out.ts`,
		find: 'isChordError(error, "forbidden") ? "signOutRefused" : "signOutFailed"',
		replace: '"signOutFailed" as const',
		tests: [`${C}/test/account-menu.test.ts`],
	},
	{
		rule: "a failed sign-out is said in the chrome's words",
		file: `${C}/sign-out.ts`,
		find: "throw new PluginError(",
		replace: "throw error; void new PluginError(",
		tests: [`${C}/test/account-menu.test.ts`, `${C}/test/corner-button.test.ts`, `${C}/test/me-page.test.ts`],
	},
	{
		rule: "the desktop corner shows a failed Sign out outside its menu",
		file: `${C}/corner-button.tsx`,
		find: "<ErrorLine text={action.error} />",
		replace: "",
		tests: [`${C}/test/corner-button.test.ts`],
	},
	{
		rule: "the view's area is a stacking context of its own",
		file: `${C}/frame.module.css`,
		find: "isolation: isolate;",
		replace: "",
		tests: [`${C}/test/corner-button.test.ts`],
	},
	{
		rule: "a slot inside a hosted view fills nothing",
		file: `${C}/top-bar-slot.tsx`,
		find: "const hosted = useHostedView();",
		replace: "const hosted = useHostedView() && false;",
		tests: [`${C}/test/top-bar-slot.test.ts`],
	},
	{
		rule: "a hosted view marks what it renders",
		file: "plugins/things/hosted-view.tsx",
		find: "<InHostedView>",
		replace: "<>",
		tests: [`${C}/test/top-bar-slot.test.ts`],
	},
	{
		rule: "the phone's place truncates within the bar",
		file: `${C}/top-bar.module.css`,
		find: "flex-wrap: nowrap;\n}",
		replace: "}",
		tests: [`${C}/test/phone-bar.test.ts`],
	},
	{
		rule: "the desktop's switcher truncates within the bar",
		file: `${C}/workspace-switcher.module.css`,
		find: ".trigger {\n\tmin-inline-size: 0;\n}",
		replace: "",
		tests: [`${C}/test/top-bar.test.ts`],
	},
	{
		rule: "the Plugins chip names itself on both layouts",
		file: `${C}/plugins-chip.tsx`,
		find: "aria-label={text}",
		replace: "aria-label={narrow ? text : undefined}",
		tests: [`${C}/test/plugins-chip.test.ts`],
	},
	{
		rule: "the connection names itself on both layouts",
		file: `${C}/connection.tsx`,
		find: "aria-label={t(word)}",
		replace: "aria-label={narrow ? t(word) : undefined}",
		tests: [`${C}/test/connection.test.ts`],
	},
	{
		rule: "the switcher says Home only at home",
		file: `${C}/top-bar.tsx`,
		find: '(home ? t("home") : t("workspaces"))',
		replace: 't("home")',
		tests: [`${C}/test/workspace-switcher.test.ts`],
	},
	{
		rule: "the view's boundary reports a view that throws",
		file: `${C}/view-boundary.tsx`,
		find: 'reportError("chrome: the page\'s view failed", error, BACKGROUND_CONTEXT);',
		replace: "void error;",
		tests: [`${C}/test/view-boundary.test.ts`],
	},
	{
		rule: "leaveOut resolves the built-in root",
		file: "src/api/v1/testing.ts",
		find: "const root = resolve(builtIn);",
		replace: "const root = builtIn;",
		tests: ["test/testing.test.ts"],
	},
	{
		rule: "leaveOut names only directories with a plugin",
		file: "src/api/v1/testing.ts",
		find: "if (plugins.some((plugin) =>",
		replace: "if (true || plugins.some((plugin) =>",
		tests: ["test/testing.test.ts"],
	},
];

await mutate(MUTATIONS);
