// No test hands a DOM element to one of node's comparing assertions: a failing one takes the machine's memory instead
// of failing (testing.md, "Footguns", "An element in a comparing assertion", which lists what this check refuses and
// what it misses). It reads every test file's syntax tree, not its types.

import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { parseAst } from "rolldown/parseAst";

/** This checkout's `apps/roam`. */
const APP = fileURLToPath(new URL("..", import.meta.url));

/** A syntax tree node, as far as the check reads it. */
type Node = { readonly type: string; readonly [key: string]: unknown };

/** One refused assertion: where, and its source. */
type Offence = { readonly file: string; readonly line: number; readonly source: string };

/** How a self-test snippet starts, as a test file does. */
const IMPORT = `import assert from "node:assert/strict";\n`;

describe("node's comparing assertions take no DOM element", () => {
	it("refuses an element operand, by its query, its binding or a value holding one; text, counts and booleans pass", () => {
		const refused = [
			`assert.equal(page.screen.queryByText("row"), null, "gone")`,
			`assert.strictEqual(screen.getByRole("button"), other)`,
			`assert.deepEqual(await screen.findAllByText("a"), [])`,
			`assert.equal(document.querySelector("[data-x]"), null)`,
			`assert.equal(row?.closest("li"), null)`,
			`assert.equal(document.activeElement, input)`,
			`assert.notStrictEqual(a, document.getElementById("x"))`,
			`assert.partialDeepStrictEqual({ row: screen.queryByText("a") }, {})`,
			`assert.strict.equal(document.querySelector("x")!, null)`,
			`const step = document.querySelector("x"); assert.equal(step, null)`,
			`const [first] = screen.getAllByRole("row"); assert.equal(first, null)`,
			`const { activeElement } = document; assert.equal(activeElement, null)`,
			`const { 0: first } = document.querySelectorAll("li"); assert.equal(first, null)`,
			`const { ...own } = screen.getByRole("row"); assert.deepEqual(own, {})`,
			`const [row = document.querySelector("li")] = []; assert.equal(row, null)`,
			`for (const row of document.querySelectorAll("li")) assert.deepEqual(row, {})`,
			`const gear = () => document.querySelector("x"); assert.equal(gear(), null)`,
			`function rowOf(id) { return document.querySelector(id); } const r = rowOf("a"); assert.equal(r, null)`,
			`function rowOf(id) { if (id) { const row = document.querySelector(id); return row; } return null; } assert.equal(rowOf("a"), null)`,
			`let row; row = screen.queryByText("a"); assert.equal(row, null)`,
			`assert.equal(document.querySelectorAll("li")[0], null)`,
			`const blocks = () => [...document.querySelectorAll("pre")]; assert.equal(blocks()[0]!, null)`,
			`const nodes = page.screen.queryAllByRole("button"); assert.equal(nodes.at(-1), undefined)`,
			`assert.equal(document.querySelectorAll("li").item(0), null)`,
			`assert.deepEqual(screen.getAllByRole("row").slice(1), [])`,
			`assert.equal(screen.getAllByRole("row").find((row) => row.id === "a"), undefined)`,
			`assert.deepEqual([...document.querySelectorAll("li")], [])`,
			`assert.deepEqual(Array.from(document.querySelectorAll("li")), [])`,
			`assert.deepEqual({ row: screen.queryByText("a") }, { row: null })`,
			`assert.equal(screen.queryByText("a") ?? undefined, undefined)`,
			`import { strictEqual } from "node:assert"; strictEqual(screen.queryByText("a"), null)`,
			`import { strict } from "node:assert"; strict.equal(screen.queryByText("a"), null)`,
			`test("x", (t) => t.assert.equal(screen.queryByText("a"), null))`,
		];
		for (const source of refused) assert.equal(offences(IMPORT + source, "case.test.tsx").length, 1, source);
		const passed = [
			`assert.ok(page.screen.queryByText("row") === null, "gone")`,
			`assert.equal(document.querySelector("[data-x]")?.textContent, "2")`,
			`assert.equal(document.querySelectorAll("li").length, 20)`,
			`assert.equal(document.querySelector("x") === null, true)`,
			`assert.equal(document.querySelector("x")?.getAttribute("aria-label"), "a")`,
			`assert.equal((document.querySelector("input") as HTMLInputElement).checked, true)`,
			`const step = document.querySelector("x"); assert.equal(step?.dataset.on, "on")`,
			`const { textContent } = screen.getByRole("button"); assert.equal(textContent, "x")`,
			`const { length } = document.querySelectorAll("li"); assert.equal(length, 0)`,
			`const [{ textContent }] = screen.getAllByRole("row"); assert.equal(textContent, "a")`,
			`for (const { value } of document.querySelectorAll("input")) assert.equal(value, "")`,
			`assert.equal(document.querySelectorAll("li")[0]?.textContent, "a")`,
			`const nodes = page.screen.queryAllByRole("button"); assert.equal(nodes.at(-1)?.textContent, "+1")`,
			`assert.deepEqual(Array.from(document.querySelectorAll("li"), (each) => each.textContent), ["a"])`,
			`assert.equal(await browser.evaluate("document.querySelector('x') === null"), true)`,
			`assert.deepEqual(rows.map((row) => row.textContent), ["a"])`,
			`assert.equal(headers.get("set-cookie"), null)`,
			`assert.equal(names.at(0), "a")`,
			`expectEqual(document.querySelector("x"), null)`,
			`const mark = document.querySelector("x"); for (const [id, mark] of expected) assert.deepEqual(markIn(id), mark)`,
			`{ const row = screen.queryByText("a"); } const row = "x"; assert.equal(row, "x")`,
			`function rowOf(id) { const row = document.querySelector(id); return row?.textContent; } assert.equal(rowOf("a"), "x")`,
		];
		for (const source of passed) assert.deepEqual(offences(IMPORT + source, "case.test.tsx"), [], source);
		// Not node's assert: no import of it names `assert`.
		assert.deepEqual(offences(`assert.equal(document.querySelector("x"), null)`, "case.test.tsx"), []);
	});

	it("no test file hands one an element", () => {
		const found = ["src", "plugins", "test", "docs/recipes"].flatMap((dir) =>
			testFiles(dir).flatMap((file) => offences(readFileSync(join(APP, file), "utf8"), file)),
		);
		assert.ok(
			found.length === 0,
			`assert on text or null instead (\`assert.ok(x === null, msg)\`, \`x?.textContent\`), testing.md "Footguns":\n${found
				.map(({ file, line, source }) => `  ${file}:${line}  ${source}`)
				.join("\n")}`,
		);
	});
});

/** Every test file under `dir` (relative to `apps/roam`): a `.test.ts` or `.test.tsx`, or any file in a `test/` folder. */
function testFiles(dir: string): string[] {
	const out: string[] = [];
	for (const entry of readdirSync(join(APP, dir), { withFileTypes: true })) {
		const path = join(dir, entry.name);
		if (entry.isDirectory()) {
			if (entry.name !== "node_modules" && entry.name !== "dist") out.push(...testFiles(path));
		} else if (/\.test\.tsx?$/.test(entry.name) || (/(^|\/)test\//.test(path) && /\.tsx?$/.test(entry.name))) {
			out.push(path);
		}
	}
	return out;
}

/** node's assertions that compare their operands, and so inspect them when they fail. */
const COMPARING = new Set([
	"equal",
	"strictEqual",
	"deepEqual",
	"deepStrictEqual",
	"partialDeepStrictEqual",
	"notEqual",
	"notStrictEqual",
	"notDeepEqual",
	"notDeepStrictEqual",
]);

/** A call returning an element or a list of them, by its function's name. */
const ELEMENT_CALL =
	/^((get|query|find)(All)?By[A-Z]\w*|querySelector(All)?|closest|getElementById|getElementsBy\w+|elementFromPoint)$/;

/**
 * Properties holding an element. `body` and `target` are left out (as often a response's and an event's), and so are
 * the plain node links (`firstChild`, `lastChild`, `nextSibling`, `childNodes`): `test/insert-text.test.tsx` compares
 * bare jsdom text nodes by them, which React never rendered and which inspect small.
 */
const ELEMENT_PROPERTY = new Set([
	"activeElement",
	"parentElement",
	"parentNode",
	"firstElementChild",
	"lastElementChild",
	"nextElementSibling",
	"previousElementSibling",
	"documentElement",
]);

/** Methods of a list that answer some of its items (an element of a list of elements, or a list of them). */
const ITEM_METHODS = new Set([
	"at",
	"item",
	"find",
	"findLast",
	"slice",
	"filter",
	"reverse",
	"toReversed",
	"sort",
	"toSorted",
	"values",
]);

/** The names `node:assert` is bound to by a file's imports: the module, and its comparing functions by name. */
type AssertNames = { readonly modules: Set<string>; readonly functions: Set<string> };

/** A declared name: whether it holds an element, or (a function) returns one. */
type Binding = { element: boolean };

/** A block's names, and the scope around it. */
type Scope = { readonly parent: Scope | undefined; readonly names: Map<string, Binding> };

/** An expression the check reads, with the scope its names resolve in. */
type Site = { readonly node: Node; readonly scope: Scope };

/** One step from a value into a part of it, as a binding pattern takes it: an item, or a property by name. */
type Step = { readonly kind: "item" } | { readonly kind: "property"; readonly name: string };

/** What a binding takes: the value at `site`, then down `path` (`const [{ textContent }] = rows`). */
type Source = { readonly site: Site; readonly path: readonly Step[] };

/** A file's walk: its comparing assertions, and the sources that make a name an element when they hold one. */
type Walk = {
	readonly asserts: Site[];
	readonly sources: { readonly binding: Binding; readonly source: Source }[];
	readonly assignments: { readonly pattern: Node; readonly source: Source }[];
	readonly assertNames: AssertNames;
};

/** The comparing assertions in `text` (the source of `name`) with an element among their operands. */
function offences(text: string, name: string): Offence[] {
	const tree = parseAst(text, { lang: name.endsWith(".tsx") ? "tsx" : "ts" }, name) as unknown as Node;
	const walked: Walk = { asserts: [], sources: [], assignments: [], assertNames: assertNames(tree.body as Node[]) };
	walk(tree, newScope(undefined), undefined, walked);
	// A name assigned later (`row = …`) is the one its scope chain declares; every name is declared once the walk is done.
	for (const { pattern, source } of walked.assignments) {
		bindPattern(pattern, source, source.site.scope, (each) => lookup(source.site.scope, each), walked);
	}
	// One binding may come from another (`const row = rowOf(id)`): repeat until nothing new holds an element.
	for (let changed = true; changed; ) {
		changed = false;
		for (const { binding, source } of walked.sources) {
			if (binding.element || !sourceHolds(source)) continue;
			binding.element = true;
			changed = true;
		}
	}
	const lineStarts = [0];
	for (let at = text.indexOf("\n"); at !== -1; at = text.indexOf("\n", at + 1)) lineStarts.push(at + 1);
	const found: Offence[] = [];
	for (const { node, scope } of walked.asserts) {
		const operands = (node.arguments as Node[]).slice(0, 2);
		if (!operands.some((operand) => holdsElement(operand, scope))) continue;
		const start = node.start as number;
		const line = lineStarts.findLastIndex((lineStart) => lineStart <= start) + 1;
		found.push({ file: name, line, source: text.slice(start, node.end as number).split("\n")[0]! });
	}
	return found;
}

/** The names a file's imports of `node:assert` give: the default, a namespace and `strict` as modules, the comparing functions. */
function assertNames(statements: readonly Node[]): AssertNames {
	const modules = new Set<string>();
	const functions = new Set<string>();
	for (const node of statements) {
		if (node.type !== "ImportDeclaration") continue;
		const from = (node.source as { value: unknown }).value;
		if (from !== "node:assert" && from !== "node:assert/strict" && from !== "assert") continue;
		for (const specifier of node.specifiers as Node[]) {
			const local = (specifier.local as { name: string }).name;
			if (specifier.type !== "ImportSpecifier") modules.add(local);
			else {
				const imported = (specifier.imported as { name: string }).name;
				if (imported === "strict") modules.add(local);
				else if (COMPARING.has(imported)) functions.add(local);
			}
		}
	}
	return { modules, functions };
}

/** A scope inside `parent`. */
function newScope(parent: Scope | undefined): Scope {
	return { parent, names: new Map() };
}

/** The binding `name` resolves to from `scope`, none for a global. */
function lookup(scope: Scope, name: string): Binding | undefined {
	for (let at: Scope | undefined = scope; at !== undefined; at = at.parent) {
		const binding = at.names.get(name);
		if (binding !== undefined) return binding;
	}
	return undefined;
}

/** The binding of `name` declared in `scope` (one per name and scope). */
function declared(scope: Scope, name: string): Binding {
	let binding = scope.names.get(name);
	if (binding === undefined) {
		binding = { element: false };
		scope.names.set(name, binding);
	}
	return binding;
}

/** Declares the names `pattern` binds in `scope`, each taking its part of `source` (if any). */
function declare(pattern: Node, scope: Scope, source: Source | undefined, walked: Walk): void {
	bindPattern(pattern, source, scope, (name) => declared(scope, name), walked);
}

/**
 * Gives each name of `pattern` (`a`, `[a, b]`, `{ a, b: c }`, `...rest`, `a = fallback`) the binding `bindingOf`
 * answers, taking its part of `source`: an array pattern's items, an object pattern's properties by name, a rest the
 * whole; a default value read in `scope` is a source of its own.
 */
function bindPattern(
	pattern: Node,
	source: Source | undefined,
	scope: Scope,
	bindingOf: (name: string) => Binding | undefined,
	walked: Walk,
): void {
	const down = (step: Step): Source | undefined => source && { site: source.site, path: [...source.path, step] };
	switch (pattern.type) {
		case "Identifier": {
			const binding = bindingOf(pattern.name as string);
			if (binding !== undefined && source !== undefined) walked.sources.push({ binding, source });
			return;
		}
		case "ArrayPattern":
			for (const element of pattern.elements as (Node | null)[]) {
				if (element === null) continue;
				if (element.type === "RestElement") bindPattern(element.argument as Node, source, scope, bindingOf, walked);
				else bindPattern(element, down({ kind: "item" }), scope, bindingOf, walked);
			}
			return;
		case "ObjectPattern":
			for (const property of pattern.properties as Node[]) {
				if (property.type === "RestElement") {
					// The rest copies the value's own keys: an element's React fiber among them.
					bindPattern(property.argument as Node, source, scope, bindingOf, walked);
				} else bindPattern(property.value as Node, down(keyStep(property)), scope, bindingOf, walked);
			}
			return;
		case "AssignmentPattern":
			bindPattern(pattern.left as Node, source, scope, bindingOf, walked);
			bindPattern(
				pattern.left as Node,
				{ site: { node: pattern.right as Node, scope }, path: [] },
				scope,
				bindingOf,
				walked,
			);
			return;
	}
}

/** The step an object pattern's property takes: its name, or an item (a number, a computed key). */
function keyStep(property: Node): Step {
	const key = property.key as Node;
	if (property.computed !== true && key.type === "Identifier") return { kind: "property", name: key.name as string };
	if (key.type === "Literal" && typeof key.value === "string") return { kind: "property", name: key.value };
	return { kind: "item" };
}

/** Whether a source's value holds an element: an item of one holds it still, a property only when it is an element's. */
function sourceHolds({ site, path }: Source): boolean {
	let holds = holdsElement(site.node, site.scope);
	for (const step of path) holds = step.kind === "item" ? holds : ELEMENT_PROPERTY.has(step.name);
	return holds;
}

/**
 * Walks `node` in `scope`, declaring names in the scope that holds them (a block, a function, a loop, a `catch`) and
 * recording the comparing assertions; `fn` is the binding of the function whose `return`s are walked, if named.
 */
function walk(node: unknown, scope: Scope, fn: Binding | undefined, walked: Walk): void {
	if (Array.isArray(node)) {
		for (const child of node) walk(child, scope, fn, walked);
		return;
	}
	if (node === null || typeof node !== "object") return;
	const each = node as Node;
	switch (each.type) {
		case "FunctionDeclaration": {
			const id = each.id as Node | null;
			walkFunction(each, scope, id === null ? undefined : declared(scope, id.name as string), walked);
			return;
		}
		case "ArrowFunctionExpression":
		case "FunctionExpression":
			walkFunction(each, scope, undefined, walked);
			return;
		case "VariableDeclarator": {
			const id = each.id as Node;
			const init = each.init as Node | null;
			if (init !== null && isFunction(init) && id.type === "Identifier") {
				walkFunction(init, scope, declared(scope, id.name as string), walked);
				return;
			}
			declare(id, scope, init === null ? undefined : { site: { node: init, scope }, path: [] }, walked);
			walk(init, scope, fn, walked);
			return;
		}
		case "AssignmentExpression":
			if (each.operator === "=") {
				walked.assignments.push({
					pattern: each.left as Node,
					source: { site: { node: each.right as Node, scope }, path: [] },
				});
			}
			walk(each.right, scope, fn, walked);
			return;
		case "ForOfStatement":
		case "ForInStatement": {
			const inner = newScope(scope);
			const left = each.left as Node;
			// A `for … of` variable is an item of the list; a `for … in` one a key: no element.
			const source: Source | undefined =
				each.type === "ForOfStatement"
					? { site: { node: each.right as Node, scope }, path: [{ kind: "item" }] }
					: undefined;
			if (left.type === "VariableDeclaration") {
				for (const declarator of left.declarations as Node[]) declare(declarator.id as Node, inner, source, walked);
			} else if (source !== undefined) walked.assignments.push({ pattern: left, source });
			walk(each.right, scope, fn, walked);
			walk(each.body, inner, fn, walked);
			return;
		}
		case "ForStatement":
		case "BlockStatement":
		case "StaticBlock": {
			const inner = newScope(scope);
			for (const [key, value] of Object.entries(each)) if (key !== "type") walk(value, inner, fn, walked);
			return;
		}
		case "CatchClause": {
			const inner = newScope(scope);
			if (each.param !== null) declare(each.param as Node, inner, undefined, walked);
			walk((each.body as Node).body, inner, fn, walked);
			return;
		}
		case "ReturnStatement":
			if (fn !== undefined && each.argument !== null) {
				walked.sources.push({ binding: fn, source: { site: { node: each.argument as Node, scope }, path: [] } });
			}
			walk(each.argument, scope, fn, walked);
			return;
		case "CallExpression":
			if (isComparing(each.callee as Node, walked.assertNames)) walked.asserts.push({ node: each, scope });
			break;
	}
	for (const value of Object.values(each)) if (typeof value === "object") walk(value, scope, fn, walked);
}

/** Walks a function in a scope of its own (its parameters and its body's names); its `return`s feed `binding`. */
function walkFunction(node: Node, scope: Scope, binding: Binding | undefined, walked: Walk): void {
	const inner = newScope(scope);
	for (const param of node.params as Node[]) {
		declare(param, inner, undefined, walked);
		walk(param, inner, undefined, walked); // its default values
	}
	const body = node.body as Node;
	if (body.type === "BlockStatement") {
		walk(body.body, inner, binding, walked);
		return;
	}
	if (binding !== undefined)
		walked.sources.push({ binding, source: { site: { node: body, scope: inner }, path: [] } });
	walk(body, inner, undefined, walked);
}

/** Whether `node` is a function expression (an arrow or `function`). */
function isFunction(node: Node): boolean {
	return node.type === "ArrowFunctionExpression" || node.type === "FunctionExpression";
}

/** Whether `callee` is one of node's comparing assertions: `assert.equal`, `assert.strict.equal`, `t.assert.equal`, `strictEqual`. */
function isComparing(callee: Node, asserts: AssertNames): boolean {
	if (callee.type === "Identifier") return asserts.functions.has(callee.name as string);
	if (callee.type !== "MemberExpression" || !COMPARING.has(propertyName(callee) ?? "")) return false;
	const object = callee.object as Node;
	if (object.type === "Identifier") return asserts.modules.has(object.name as string);
	if (object.type !== "MemberExpression") return false;
	// node:test's context (`t.assert`), or the strict form of an imported module (`assert.strict`).
	if (propertyName(object) === "assert") return true;
	const module = object.object as Node;
	return (
		propertyName(object) === "strict" && module.type === "Identifier" && asserts.modules.has(module.name as string)
	);
}

/** A member's property by name (`a.b`, `a["b"]`: `"b"`), none for an index or another computed key (`a[0]`, `a[i]`). */
function propertyName(member: Node): string | undefined {
	const property = member.property as Node;
	if (member.computed !== true) return property.name as string;
	return property.type === "Literal" && typeof property.value === "string" ? property.value : undefined;
}

/** Whether the value of `node`, read in `scope`, is an element or holds one where an inspect would walk into it. */
function holdsElement(node: Node, scope: Scope): boolean {
	switch (node.type) {
		case "ChainExpression":
		case "TSNonNullExpression":
		case "TSAsExpression":
		case "TSSatisfiesExpression":
		case "TSTypeAssertion":
		case "ParenthesizedExpression":
			return holdsElement(node.expression as Node, scope);
		case "AwaitExpression":
		case "SpreadElement":
			return holdsElement(node.argument as Node, scope);
		case "Identifier":
			return lookup(scope, node.name as string)?.element === true;
		case "MemberExpression": {
			// An index into a list of elements is one; a named property is one only when it is an element's.
			const name = propertyName(node);
			return name === undefined ? holdsElement(node.object as Node, scope) : ELEMENT_PROPERTY.has(name);
		}
		case "CallExpression":
			return callHoldsElement(node, scope);
		case "ArrayExpression":
			return (node.elements as (Node | null)[]).some((element) => element !== null && holdsElement(element, scope));
		case "ObjectExpression":
			return (node.properties as Node[]).some((property) =>
				holdsElement((property.type === "SpreadElement" ? property : property.value) as Node, scope),
			);
		case "ConditionalExpression":
			return holdsElement(node.consequent as Node, scope) || holdsElement(node.alternate as Node, scope);
		case "LogicalExpression":
			// `row && row.textContent` is the text or a falsy left (no element: an element is truthy).
			if (node.operator === "&&") return holdsElement(node.right as Node, scope);
			return holdsElement(node.left as Node, scope) || holdsElement(node.right as Node, scope);
		default:
			return false;
	}
}

/**
 * Whether a call answers an element or a list of them: a query, a function of the file returning one, some items of a
 * list of elements (`ITEM_METHODS`), or `Array.from`'s copy of one (not its mapped values). Any other method of an
 * element answers a plain value (`getAttribute`).
 */
function callHoldsElement(node: Node, scope: Scope): boolean {
	const callee = node.callee as Node;
	if (callee.type === "Identifier") {
		return lookup(scope, callee.name as string)?.element === true || ELEMENT_CALL.test(callee.name as string);
	}
	if (callee.type !== "MemberExpression") return false;
	const called = propertyName(callee) ?? "";
	if (ELEMENT_CALL.test(called)) return true;
	const receiver = callee.object as Node;
	if (ITEM_METHODS.has(called)) return holdsElement(receiver, scope);
	const args = node.arguments as Node[];
	const copy = receiver.type === "Identifier" && receiver.name === "Array" && called === "from" && args.length === 1;
	return copy && holdsElement(args[0]!, scope);
}
