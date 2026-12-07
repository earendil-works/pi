// What a lab scenario is: a prompt, the tools the agent gets (fake MCP servers from the real catalog, or the user's
// real MCP config), the answers of the fake tools, and a check of the final answer.

import type { McpServerSpec } from "./catalog.ts";

/** Answers one call of a fake MCP tool with its structured content; a throw becomes an MCP error result. */
export type Handler = (args: Record<string, unknown>) => unknown;

export type Scenario = {
	/** What the scenario checks, one line. */
	description: string;
	/** The user's message. */
	prompt: string;
	/**
	 * Fake MCP servers from the catalog: "all" (42 servers, about 1,200 tools) or server names. Without it the run uses
	 * the real MCP servers of ~/.pi/agent/mcp.json (and their accounts).
	 */
	catalog?: "all" | readonly string[];
	/** More fake servers, for tools the catalog does not have. */
	servers?: readonly McpServerSpec[];
	/**
	 * pi's `--tools`. Default with fake servers: `codemode,mcp__*`, so the model cannot check the fake world against the
	 * real one with `bash` and `curl` (and then trust the real one). Default without: `+codemode` (the usual tools).
	 */
	tools?: string;
	/** Answers of fake tools, by `server/tool`. Fake tools without one fail with "not connected". */
	handlers?: Readonly<Record<string, Handler>>;
	/** `true` when the final answer is right, else why not. */
	check: (answer: string) => true | string;
};
