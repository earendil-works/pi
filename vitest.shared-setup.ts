// Setup for test files that share a worker (`isolate: false`): each file ends with the process as it found it, so the
// files after it in the worker don't inherit its environment variables, working directory or fake timers. Code under
// test may write them itself (coding-agent's main() sets PI_OFFLINE), which vitest's unstubEnvs doesn't undo.
import { afterAll, beforeAll, vi } from "vitest";

let environment: Record<string, string | undefined> = {};
let directory = "";

beforeAll(() => {
	environment = { ...process.env };
	directory = process.cwd();
});

afterAll(() => {
	for (const name of Object.keys(process.env)) if (!(name in environment)) delete process.env[name];
	for (const [name, value] of Object.entries(environment)) process.env[name] = value;
	if (process.cwd() !== directory) process.chdir(directory);
	vi.useRealTimers();
});
