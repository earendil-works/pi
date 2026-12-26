/**
 * Argument parsing for `pi orchestrate`. Kept separate from the command
 * implementation so it stays dependency-free and testable.
 */

export type OrchestrateCommand =
	| {
			kind: "run";
			planPath?: string;
			stateDir?: string;
			maxWorkers?: number;
			maxRetries?: number;
			keepWorktrees?: boolean;
			init?: boolean;
			retryFailed?: boolean;
			retryTasks?: string[];
	  }
	| { kind: "plan"; requirement: string; outPath?: string; stateDir?: string; init?: boolean }
	| { kind: "validate"; planPath: string }
	| { kind: "status"; stateDir?: string }
	| { kind: "help" };

export type OrchestrateParseResult = OrchestrateCommand | { kind: "error"; message: string };

function parseCount(value: string | undefined, flag: string, minimum: number): number {
	if (value === undefined) throw new Error(`${flag} requires a value`);
	const parsed = Number(value);
	if (!Number.isInteger(parsed) || parsed < minimum) {
		throw new Error(`${flag} must be an integer of at least ${minimum}`);
	}
	return parsed;
}

function requireValue(args: string[], index: number, flag: string): string {
	const value = args[index];
	if (value === undefined) throw new Error(`${flag} requires a value`);
	return value;
}

/** Parse the arguments after `orchestrate`. */
export function parseOrchestrateArgs(args: string[]): OrchestrateParseResult {
	const [subcommand, ...rest] = args;
	if (subcommand === undefined || subcommand === "--help" || subcommand === "-h" || subcommand === "help") {
		return { kind: "help" };
	}
	const flags = rest.filter((arg) => arg !== "--offline");
	try {
		switch (subcommand) {
			case "run": {
				const command: OrchestrateCommand = { kind: "run" };
				for (let index = 0; index < flags.length; index++) {
					const flag = flags[index];
					if (flag === "--plan" || flag === "-p") command.planPath = requireValue(flags, ++index, flag);
					else if (flag === "--state") command.stateDir = requireValue(flags, ++index, flag);
					else if (flag === "--workers")
						command.maxWorkers = parseCount(requireValue(flags, ++index, flag), flag, 1);
					else if (flag === "--retries")
						command.maxRetries = parseCount(requireValue(flags, ++index, flag), flag, 0);
					else if (flag === "--keep-worktrees") command.keepWorktrees = true;
					else if (flag === "--init") command.init = true;
					else if (flag === "--retry-failed") command.retryFailed = true;
					else if (flag === "--retry-task") {
						command.retryTasks = command.retryTasks ?? [];
						command.retryTasks.push(requireValue(flags, ++index, flag));
					} else throw new Error(`unknown option ${flag}`);
				}
				return command;
			}
			case "plan": {
				const command: OrchestrateCommand = { kind: "plan", requirement: "" };
				for (let index = 0; index < flags.length; index++) {
					const flag = flags[index];
					if (flag === "--requirement" || flag === "-r") command.requirement = requireValue(flags, ++index, flag);
					else if (flag === "--out") command.outPath = requireValue(flags, ++index, flag);
					else if (flag === "--state") command.stateDir = requireValue(flags, ++index, flag);
					else if (flag === "--init") command.init = true;
					else throw new Error(`unknown option ${flag}`);
				}
				if (command.requirement.trim() === "") throw new Error("plan requires --requirement");
				return command;
			}
			case "validate": {
				const planPath = flags.find((flag) => !flag.startsWith("-"));
				if (planPath === undefined) throw new Error("validate requires a plan file");
				return { kind: "validate", planPath };
			}
			case "status": {
				let stateDir: string | undefined;
				for (let index = 0; index < flags.length; index++) {
					const flag = flags[index];
					if (flag === "--state") stateDir = requireValue(flags, ++index, flag);
					else throw new Error(`unknown option ${flag}`);
				}
				return { kind: "status", stateDir };
			}
			default:
				throw new Error(`unknown orchestrate command ${subcommand}`);
		}
	} catch (error) {
		return { kind: "error", message: error instanceof Error ? error.message : String(error) };
	}
}
