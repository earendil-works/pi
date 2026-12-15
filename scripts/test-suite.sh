#!/usr/bin/env bash
# Runs one of CI's test suites, each a part of the root vitest run (vitest.config.ts): coding-agent, durable or chord
# (that package's projects), or other (the scripts' and pi-tui's node:test suites and every other project, so new
# packages are tested without editing the workflow).
set -euo pipefail

suite="${1:?usage: scripts/test-suite.sh <coding-agent|durable|chord|other>}"
vitest=(node node_modules/vitest/dist/cli.js --run)
case "$suite" in
	coding-agent) exec "${vitest[@]}" --project @earendil-works/pi-coding-agent --project pi-coding-agent-isolated ;;
	durable) exec "${vitest[@]}" --project @earendil-works/pi-durable --project "durable-*" ;;
	chord) exec "${vitest[@]}" --project @earendil-works/chord --project chord-isolated ;;
	other) ;;
	*)
		echo "unknown suite: $suite" >&2
		exit 2
		;;
esac
# Every project the other suites do not run (names have no spaces).
projects=$("${vitest[@]:0:2}" list --filesOnly --json | node -e '
	let input = "";
	process.stdin.on("data", (chunk) => (input += chunk)).on("end", () => {
		const taken = /^(@earendil-works\/(pi-coding-agent|pi-durable|chord)|pi-coding-agent-isolated|chord-isolated|durable-.*)$/;
		const names = new Set(JSON.parse(input).map((file) => file.projectName));
		for (const name of names) if (!taken.test(name)) console.log(`--project=${name}`);
	});
')
npm run test:scripts
npm run test --workspace packages/tui
# shellcheck disable=SC2086
"${vitest[@]}" $projects
