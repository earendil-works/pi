// The mutation check (testing.md rule 9; `test/mutate.ts`) for the chrome's rules and the parts it brings with it (the
// sign-in plugin's `MySignIns` and sign-out route, the page's holds, `signOut`, `testServer`'s `leaveOut`). Run by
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
		find: "return target === null ? null : createPortal(children, target);",
		replace: "return target === null ? children : createPortal(children, target);",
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
];

await mutate(MUTATIONS);
