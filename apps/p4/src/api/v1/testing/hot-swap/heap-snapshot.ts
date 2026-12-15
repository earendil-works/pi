// A V8 heap snapshot (`.heapsnapshot`, as `v8.writeHeapSnapshot` and DevTools' `HeapProfiler.takeHeapSnapshot`
// write it) read into typed arrays, and the shortest strong path from the snapshot's root to a node: what keeps a
// retired plugin generation alive. Read as a stream (a page's snapshot is hundreds of MB, past what one `JSON.parse`
// of the whole takes): the numeric arrays straight into `Uint32Array`s, the strings one token at a time.

import { createReadStream } from "node:fs";
import { StringDecoder } from "node:string_decoder";

/** A snapshot's graph: the nodes and edges as V8 lays them out, their field layout, and the strings they name. */
export type HeapGraph = {
	readonly nodes: Uint32Array;
	readonly edges: Uint32Array;
	readonly strings: readonly string[];
	readonly nodeFields: number;
	readonly edgeFields: number;
	readonly nodeTypes: readonly string[];
	readonly edgeTypes: readonly string[];
	/** Each node's first edge (an index into `edges`, in values), and one past the last node's. */
	readonly firstEdge: Uint32Array;
};

/** One hop of a retaining path: the edge from the previous node and the node it reaches. */
export type Hop = { readonly edge: string; readonly node: string };

/** Reads the snapshot at `path`. */
export async function readHeapSnapshot(path: string): Promise<HeapGraph> {
	const reader = new SnapshotReader();
	const decoder = new StringDecoder("utf8");
	for await (const chunk of createReadStream(path, { highWaterMark: 1 << 22 })) {
		reader.push(decoder.write(chunk as Buffer));
	}
	reader.push(decoder.end());
	return reader.graph();
}

/** The indexes (in nodes, not values) of every node whose name `match` accepts. */
export function nodesNamed(graph: HeapGraph, match: (name: string) => boolean): number[] {
	const found: number[] = [];
	const count = graph.nodes.length / graph.nodeFields;
	for (let node = 0; node < count; node++) {
		if (match(graph.strings[graph.nodes[node * graph.nodeFields + 1]!]!)) found.push(node);
	}
	return found;
}

/**
 * The nodes whose property `property` is a string, by that string: generation tokens (`generations.ts`) found by their
 * `hsTokenName`.
 */
export function nodesByStringProperty(graph: HeapGraph, property: string): Map<string, number> {
	const { nodes, edges, nodeFields, edgeFields, edgeTypes, nodeTypes, firstEdge, strings } = graph;
	const named = edgeTypes.indexOf("property");
	const string = nodeTypes.indexOf("string");
	const found = new Map<string, number>();
	const count = nodes.length / nodeFields;
	for (let node = 0; node < count; node++) {
		for (let edge = firstEdge[node]!; edge < firstEdge[node + 1]!; edge += edgeFields) {
			if (edges[edge] !== named || strings[edges[edge + 1]!] !== property) continue;
			const to = edges[edge + 2]!;
			if (nodes[to] === string) found.set(strings[nodes[to + 1]!]!, node);
		}
	}
	return found;
}

/** The node's text: its type, name (cut at 120 characters) and V8 id. */
export function describeNode(graph: HeapGraph, node: number): string {
	const at = node * graph.nodeFields;
	const name = graph.strings[graph.nodes[at + 1]!]!.replace(/\s+/g, " ");
	return `${graph.nodeTypes[graph.nodes[at]!]} ${JSON.stringify(name.length > 120 ? `${name.slice(0, 120)}…` : name)} @${graph.nodes[at + 2]}`;
}

/**
 * The shortest paths from the snapshot's root to each of `targets` over strong edges (weak ones skipped), each a list of
 * hops from the root; `undefined` for a target no strong path reaches. One breadth-first walk serves all targets.
 */
export function retainingPaths(graph: HeapGraph, targets: readonly number[]): (readonly Hop[] | undefined)[] {
	const { nodes, edges, nodeFields, edgeFields, edgeTypes, firstEdge } = graph;
	const count = nodes.length / nodeFields;
	const weak = edgeTypes.indexOf("weak");
	// The targets a `WeakRef` read in the job that took the snapshot keeps to the job's end: the probe's own reads.
	const keptDuringJob = graph.strings.indexOf("weak_refs_keep_during_job");
	// The edge that first reached each node (an index into `edges`, in values), and the node it came from.
	const via = new Int32Array(count).fill(-1);
	const from = new Int32Array(count).fill(-1);
	const seen = new Uint8Array(count);
	const queue = new Uint32Array(count);
	let head = 0;
	let tail = 0;
	queue[tail++] = 0;
	seen[0] = 1;
	while (head < tail) {
		const node = queue[head++]!;
		for (let edge = firstEdge[node]!; edge < firstEdge[node + 1]!; edge += edgeFields) {
			if (edges[edge] === weak || fromTable(graph, node, edge) || edges[edge + 1] === keptDuringJob) continue;
			const to = edges[edge + 2]! / nodeFields;
			if (seen[to] === 1) continue;
			seen[to] = 1;
			via[to] = edge;
			from[to] = node;
			queue[tail++] = to;
		}
	}
	return targets.map((target) => {
		if (seen[target] !== 1) return undefined;
		const hops: Hop[] = [];
		for (let node = target; node !== 0; node = from[node]!) {
			hops.push({ edge: edgeName(graph, via[node]!), node: describeNode(graph, node) });
		}
		return hops.reverse();
	});
}

/**
 * Whether `edge` of `node` is a WeakMap table's edge to one of its values: V8 lists it beside the key's own edge to the
 * value, and only the key's keeps the value (an ephemeron), so a path through the table would name the wrong holder.
 */
function fromTable(graph: HeapGraph, node: number, edge: number): boolean {
	const { edges, edgeTypes, strings, nodes, nodeFields } = graph;
	if (edgeTypes[edges[edge]!] !== "internal") return false;
	const name = strings[edges[edge + 1]!]!;
	const table = TABLE.exec(name);
	return table !== null && Number(table[1]) === nodes[node * nodeFields + 2];
}

const TABLE = /pair in WeakMap \(table @(\d+)\)$/;

/** An edge's text: its type and its name (a property's) or index (an element's, a hidden one's). */
function edgeName(graph: HeapGraph, edge: number): string {
	const type = graph.edgeTypes[graph.edges[edge]!]!;
	const nameOrIndex = graph.edges[edge + 1]!;
	const named = type !== "element" && type !== "hidden";
	return `${type}:${named ? graph.strings[nameOrIndex] : `[${nameOrIndex}]`}`;
}

/** The snapshot's text as it arrives, cut into its parts: the head (meta), the two numeric arrays, the strings. */
class SnapshotReader {
	#phase: "head" | "nodes" | "between" | "edges" | "tail" | "strings" | "done" = "head";
	#text = "";
	#meta: { nodeFields: string[]; edgeFields: string[]; nodeTypes: string[]; edgeTypes: string[] } | undefined;
	#nodes = new Uint32Array(0);
	#edges = new Uint32Array(0);
	#filled = 0;
	#number = -1;
	readonly #strings: string[] = [];

	push(text: string): void {
		this.#text += text;
		let at = 0;
		while (at < this.#text.length && this.#phase !== "done") {
			const next = this.#step(at);
			// A step that took nothing waits for more text.
			if (next === at) break;
			at = next;
		}
		this.#text = this.#text.slice(at);
	}

	graph(): HeapGraph {
		const meta = this.#meta;
		if (meta === undefined || this.#phase !== "done") throw new Error("heap snapshot: incomplete");
		const nodeFields = meta.nodeFields.length;
		const edgeFields = meta.edgeFields.length;
		const count = this.#nodes.length / nodeFields;
		const firstEdge = new Uint32Array(count + 1);
		const edgeCount = meta.nodeFields.indexOf("edge_count");
		for (let node = 0; node < count; node++) {
			firstEdge[node + 1] = firstEdge[node]! + this.#nodes[node * nodeFields + edgeCount]! * edgeFields;
		}
		return {
			nodes: this.#nodes,
			edges: this.#edges,
			strings: this.#strings,
			nodeFields,
			edgeFields,
			nodeTypes: meta.nodeTypes,
			edgeTypes: meta.edgeTypes,
			firstEdge,
		};
	}

	/** Takes what it can from `at` on; answers where the next step starts (unchanged when it needs more text). */
	#step(at: number): number {
		switch (this.#phase) {
			case "head":
				return this.#head(at);
			case "nodes":
			case "edges":
				return this.#numbers(at);
			case "between":
				return this.#seek(at, '"edges":[', "edges");
			case "tail":
				return this.#seek(at, '"strings":[', "strings");
			case "strings":
				return this.#stringToken(at);
			case "done":
				return this.#text.length;
		}
	}

	#head(at: number): number {
		const mark = '"nodes":[';
		const end = this.#text.indexOf(mark, at);
		if (end < 0) return at;
		// `{"snapshot":{…},` before the nodes.
		const head = this.#text
			.slice(at, end)
			.trim()
			.replace(/^\{\s*"snapshot"\s*:/, "")
			.replace(/,\s*$/, "");
		const snapshot = JSON.parse(head) as {
			meta: { node_fields: string[]; edge_fields: string[]; node_types: [string[]]; edge_types: [string[]] };
			node_count: number;
			edge_count: number;
		};
		this.#meta = {
			nodeFields: snapshot.meta.node_fields,
			edgeFields: snapshot.meta.edge_fields,
			nodeTypes: snapshot.meta.node_types[0],
			edgeTypes: snapshot.meta.edge_types[0],
		};
		this.#nodes = new Uint32Array(snapshot.node_count * snapshot.meta.node_fields.length);
		this.#edges = new Uint32Array(snapshot.edge_count * snapshot.meta.edge_fields.length);
		this.#phase = "nodes";
		this.#filled = 0;
		return end + mark.length;
	}

	#numbers(at: number): number {
		const target = this.#phase === "nodes" ? this.#nodes : this.#edges;
		const text = this.#text;
		let index = at;
		for (; index < text.length; index++) {
			const code = text.charCodeAt(index);
			if (code >= 48 && code <= 57) {
				this.#number = (this.#number < 0 ? 0 : this.#number * 10) + (code - 48);
				continue;
			}
			if (this.#number >= 0) {
				target[this.#filled++] = this.#number;
				this.#number = -1;
			}
			if (code === 93) {
				// `]`: the array ended.
				if (this.#filled !== target.length) {
					throw new Error(
						`heap snapshot: ${this.#phase} holds ${this.#filled} values, ${target.length} announced`,
					);
				}
				this.#phase = this.#phase === "nodes" ? "between" : "tail";
				return index + 1;
			}
		}
		return index;
	}

	#seek(at: number, mark: string, next: "edges" | "strings"): number {
		const found = this.#text.indexOf(mark, at);
		if (found < 0) return Math.max(at, this.#text.length - mark.length);
		this.#phase = next;
		this.#filled = 0;
		return found + mark.length;
	}

	#stringToken(at: number): number {
		const text = this.#text;
		let index = at;
		while (index < text.length && text[index] !== '"' && text[index] !== "]") index++;
		if (index >= text.length) return index;
		if (text[index] === "]") {
			this.#phase = "done";
			return text.length;
		}
		let end = index + 1;
		let escaped = false;
		for (; end < text.length; end++) {
			const char = text[end];
			if (escaped) escaped = false;
			else if (char === "\\") escaped = true;
			else if (char === '"') break;
		}
		if (end >= text.length) return index;
		const raw = text.slice(index, end + 1);
		this.#strings.push(raw.includes("\\") ? (JSON.parse(raw) as string) : raw.slice(1, -1));
		return end + 1;
	}
}
