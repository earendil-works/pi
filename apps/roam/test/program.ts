// A program's round trip for the machine kinds' tests: a shell that prints its folder, reads a line from stdin and
// answers it with a variable it was given, so one run shows where it ran, that stdin and stdout are piped both ways,
// that the variables reached it, and its exit code.

import type { MachineProcess, MachineProcessOptions } from "@earendil-works/pi-roam/v1/worker/environments";

/** What the program printed (its folder, then `hi there`) and its exit code. */
export type Talked = { readonly output: string; readonly code: number };

/** The program: its folder, then the line read and the variable `PI_ROAM_TEST_WORD`. */
const TALK = ["sh", "-c", 'pwd; read line; printf "%s %s\\n" "$line" "$PI_ROAM_TEST_WORD"'];

/** Runs the program through `start`, writes `hi` to it, closes its stdin and waits for its end. */
export async function talked(start: (options: MachineProcessOptions) => Promise<MachineProcess>): Promise<Talked> {
	const decoder = new TextDecoder();
	let output = "";
	const program = await start({
		argv: TALK,
		env: { PI_ROAM_TEST_WORD: "there" },
		onStdout: (bytes) => {
			output += decoder.decode(bytes, { stream: true });
		},
	});
	program.write("hi\n");
	program.closeStdin();
	const code = await program.exited;
	return { output: output + decoder.decode(), code };
}
