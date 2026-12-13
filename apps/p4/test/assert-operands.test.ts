// No test hands a DOM element to one of node's comparing assertions (testing.md, "Footguns"). A failing
// `assert.equal`, `deepEqual` or one of their kin builds its message, also when given one, from a depth-1000 inspect of
// both operands that ignores `util.inspect.custom`, then diffs the lines with a Myers diff that holds about 8 × lines²
// bytes outside the JS heap. An element React rendered carries its fiber as an own key (`__reactFiber$…`), which
// reaches the whole page: about 400,000 lines, so the run takes the machine's memory instead of failing. The check
// reads every test file's syntax tree and refuses such an operand: a Testing Library query (`getBy…`, `queryBy…`,
// `findBy…`, their `All` forms), a DOM query (`querySelector`, `querySelectorAll`, `closest`, `getElementById`,
// `getElementsBy…`), an element property (`activeElement`, `parentElement`, …), a name bound to one in the operand's
// scope (a variable, a destructured or loop variable, a later assignment, a function of the file returning one, its
// call), or an array, object, `Array.from`, condition or fallback holding one. It is syntactic, so it misses what only
// types show: an element from a function of another file or a method, a parameter, a property of an object
// (`page.row`, a ref's `current`, an event's `target`, `document.body`), a callback's result (`rows.map(…)`,
// `rows.find(…)`), a node property not listed (`firstChild`); and a name assigned an element anywhere counts as one
// everywhere in its scope.

import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { parseAst } from "rolldown/parseAst";

/** This checkout's `apps/p4`. */
const APP = fileURLToPath(new URL("..", import.meta.url));

/** A syntax tree node, as far as the check reads it. */
type Node = { readonly type: string; readonly [key: string]: unknown };

/** One refused assertion: where, and its source. */
type Offence = { readonly file: string; readonly line: number; readonly source: string };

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
			`assert.strict.equal(document.querySelector("x")!, null)`,
			`const step = document.querySelector("x"); assert.equal(step, null)`,
			`const [first] = screen.getAllByRole("row"); assert.equal(first, null)`,
			`for (const row of document.querySelectorAll("li")) assert.deepEqual(row, {})`,
			`const gear = () => document.querySelector("x"); assert.equal(gear(), null)`,
			`function rowOf(id) { return document.querySelector(id); } const r = rowOf("a"); assert.equal(r, null)`,
			`function rowOf(id) { if (id) { const row = document.querySelector(id); return row; } return null; } assert.equal(rowOf("a"), null)`,
			`let row; row = screen.queryByText("a"); assert.equal(row, null)`,
			`assert.deepEqual([...document.querySelectorAll("li")], [])`,
			`assert.deepEqual(Array.from(document.querySelectorAll("li")), [])`,
			`assert.deepEqual({ row: screen.queryByText("a") }, { row: null })`,
			`assert.equal(screen.queryByText("a") ?? undefined, undefined)`,
			`import { strictEqual } from "node:assert"; strictEqual(screen.queryByText("a"), null)`,
			`test("x", (t) => t.assert.equal(screen.queryByText("a"), null))`,
		];
		for (const source of refused) assert.equal(offences(source, "case.test.tsx").length, 1, source);
		const passed = [
			`assert.ok(page.screen.queryByText("row") === null, "gone")`,
			`assert.equal(document.querySelector("[data-x]")?.textContent, "2")`,
			`assert.equal(document.querySelectorAll("li").length, 20)`,
			`assert.equal(document.querySelector("x") === null, true)`,
			`const step = document.querySelector("x"); assert.equal(step?.dataset.on, "on")`,
			`assert.equal(await browser.evaluate("document.querySelector('x') === null"), true)`,
			`assert.deepEqual(rows.map((row) => row.textContent), ["a"])`,
			`assert.equal(headers.get("set-cookie"), null)`,
			`expectEqual(document.querySelector("x"), null)`,
			`const mark = document.querySelector("x"); for (const [id, mark] of expected) assert.deepEqual(markIn(id), mark)`,
			`{ const row = screen.queryByText("a"); } const row = "x"; assert.equal(row, "x")`,
			`function rowOf(id) { const row = document.querySelector(id); return row?.textContent; } assert.equal(rowOf("a"), "x")`,
		];
		for (const source of passed) assert.deepEqual(offences(source, "case.test.tsx"), [], source);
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

/** Every test file under `dir` (relative to `apps/p4`): a `.test.ts` or `.test.tsx`, or any file in a `test/` folder. */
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

/** node's assertions that compare their operands, and so inspect and diff them when they fail. */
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

/** Properties holding an element (a `body` or a `target` too, but those names are a response's and an event's as often). */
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

/** A declared name: whether it holds an element, or (a function) returns one. */
type Binding = { element: boolean };

/** A block's names, and the scope around it. */
type Scope = { readonly parent: Scope | undefined; readonly names: Map<string, Binding> };

/** An expression the check reads, with the scope its names resolve in. */
type Site = { readonly node: Node; readonly scope: Scope };

/** A file's walk: its comparing assertions, and the values that make a name an element when they hold one. */
type Walk = {
	readonly asserts: Site[];
	readonly sources: { readonly binding: Binding; readonly value: Site }[];
	readonly assignments: { readonly pattern: Node; readonly value: Site }[];
	readonly assertNames: ReturnType<typeof assertNames>;
};

/** The comparing assertions in `text` (the source of `name`) with an element among their operands. */
function offences(text: string, name: string): Offence[] {
	const tree = parseAst(text, { lang: name.endsWith(".tsx") ? "tsx" : "ts" }, name) as unknown as Node;
	const walked: Walk = { asserts: [], sources: [], assignments: [], assertNames: assertNames(tree.body as Node[]) };
	walk(tree, newScope(undefined), undefined, walked);
	// A name assigned later (`row = …`) is the one its scope chain declares; every name is declared once the walk is done.
	for (const { pattern, value } of walked.assignments) {
		for (const each of patternNames(pattern)) {
			const binding = lookup(value.scope, each);
			if (binding !== undefined) walked.sources.push({ binding, value });
		}
	}
	// One binding may come from another (`const row = rowOf(id)`): repeat until nothing new holds an element.
	for (let changed = true; changed; ) {
		changed = false;
		for (const { binding, value } of walked.sources) {
			if (binding.element || !holdsElement(value.node, value.scope)) continue;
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

/** The names `node:assert` is bound to by the file's imports: the module (`assert`) and its comparing functions by name. */
function assertNames(statements: readonly Node[]): { readonly modules: Set<string>; readonly functions: Set<string> } {
	const modules = new Set(["assert"]);
	const functions = new Set<string>();
	for (const node of statements) {
		if (node.type !== "ImportDeclaration") continue;
		const from = (node.source as { value: unknown }).value;
		if (from !== "node:assert" && from !== "node:assert/strict" && from !== "assert") continue;
		for (const specifier of node.specifiers as Node[]) {
			const local = (specifier.local as { name: string }).name;
			const imported = (specifier.imported as { name?: string } | undefined)?.name;
			if (specifier.type === "ImportSpecifier" && imported !== undefined && COMPARING.has(imported)) {
				functions.add(local);
			} else modules.add(local);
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

/** Declares the names `pattern` binds in `scope`, each holding an element when `value` does (if given). */
function declare(pattern: Node, scope: Scope, value: Site | undefined, walked: Walk): void {
	for (const name of patternNames(pattern)) {
		const binding: Binding = { element: false };
		scope.names.set(name, binding);
		if (value !== undefined) walked.sources.push({ binding, value });
	}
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
		case "ImportDeclaration":
			for (const specifier of each.specifiers as Node[]) declare(specifier.local as Node, scope, undefined, walked);
			return;
		case "FunctionDeclaration": {
			const id = each.id as Node | null;
			const binding: Binding = { element: false };
			if (id !== null) scope.names.set(id.name as string, binding);
			walkFunction(each, scope, binding, walked);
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
				const binding: Binding = { element: false };
				scope.names.set(id.name as string, binding);
				walkFunction(init, scope, binding, walked);
				return;
			}
			declare(id, scope, init === null ? undefined : { node: init, scope }, walked);
			walk(init, scope, fn, walked);
			return;
		}
		case "AssignmentExpression":
			if (each.operator === "=")
				walked.assignments.push({ pattern: each.left as Node, value: { node: each.right as Node, scope } });
			walk(each.right, scope, fn, walked);
			return;
		case "ForOfStatement":
		case "ForInStatement": {
			const inner = newScope(scope);
			const left = each.left as Node;
			// A `for … in` loop's variable is a key: no element.
			const value = each.type === "ForOfStatement" ? { node: each.right as Node, scope } : undefined;
			if (left.type === "VariableDeclaration") {
				for (const declarator of left.declarations as Node[]) declare(declarator.id as Node, inner, value, walked);
			} else if (value !== undefined) walked.assignments.push({ pattern: left, value });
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
				walked.sources.push({ binding: fn, value: { node: each.argument as Node, scope } });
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
	if (binding !== undefined) walked.sources.push({ binding, value: { node: body, scope: inner } });
	walk(body, inner, undefined, walked);
}

/** Whether `node` is a function expression (an arrow or `function`). */
function isFunction(node: Node): boolean {
	return node.type === "ArrowFunctionExpression" || node.type === "FunctionExpression";
}

/** The names a binding pattern declares: `a`, `[a, b]`, `{ a, b: c }`, `...rest`, `a = 1`, a typed parameter. */
function patternNames(pattern: Node): string[] {
	switch (pattern.type) {
		case "Identifier":
			return [pattern.name as string];
		case "ArrayPattern":
			return (pattern.elements as (Node | null)[]).flatMap((element) =>
				element === null ? [] : patternNames(element),
			);
		case "ObjectPattern":
			return (pattern.properties as Node[]).flatMap((property) =>
				patternNames((property.type === "RestElement" ? property : property.value) as Node),
			);
		case "RestElement":
			return patternNames(pattern.argument as Node);
		case "AssignmentPattern":
			return patternNames(pattern.left as Node);
		case "TSParameterProperty":
			return patternNames(pattern.parameter as Node);
		default:
			return [];
	}
}

/** Whether `callee` is one of node's comparing assertions: `assert.equal`, `assert.strict.equal`, `t.assert.equal`, `strictEqual`. */
function isComparing(callee: Node, asserts: ReturnType<typeof assertNames>): boolean {
	if (callee.type === "Identifier") return asserts.functions.has(callee.name as string);
	if (callee.type !== "MemberExpression" || !COMPARING.has(propertyName(callee) ?? "")) return false;
	const object = callee.object as Node;
	if (object.type === "Identifier") return asserts.modules.has(object.name as string);
	return (
		object.type === "MemberExpression" && (propertyName(object) === "assert" || propertyName(object) === "strict")
	);
}

/** A member's property by name (`a.b`: `"b"`), none for a computed one (`a[b]`). */
function propertyName(member: Node): string | undefined {
	return member.computed === true ? undefined : (member.property as { name?: string }).name;
}

/**
 * Whether the value of `node`, read in `scope`, is an element or holds one where an inspect would walk into it: a
 * query's result, an element property, a name bound to one (or its call), an `await` of one, or an array, object,
 * `Array.from`, condition or fallback with one inside. A member read off an element (`row.textContent`,
 * `rows.length`) is no element.
 */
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
		case "MemberExpression":
			return ELEMENT_PROPERTY.has(propertyName(node) ?? "");
		case "CallExpression": {
			const callee = node.callee as Node;
			if (callee.type === "Identifier") {
				return lookup(scope, callee.name as string)?.element === true || ELEMENT_CALL.test(callee.name as string);
			}
			if (callee.type !== "MemberExpression") return false;
			const called = propertyName(callee) ?? "";
			if (ELEMENT_CALL.test(called)) return true;
			const from = callee.object as Node;
			const arrayFrom = from.type === "Identifier" && from.name === "Array" && called === "from";
			return arrayFrom && (node.arguments as Node[]).some((argument) => holdsElement(argument, scope));
		}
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
