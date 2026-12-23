#!/usr/bin/env bash
# Type-checks every name the docs import from Pi Roam (`import { ... } from "@earendil-works/pi-roam/v1..."` in
# docs/**/*.md and README.md) against the real entry points and contracts: writes each as
# `import { type X as _xN } from "<spec>"` into a throwaway file inside apps/roam (so the package's own name resolves),
# runs tsc over it alone, prints each miss with its doc file and line, and exits non-zero on any. Prose mentions
# ("`X` (`/v1/web`)") are not covered.
# Run: npm run check:doc-imports (node and npx from the PATH).
set -euo pipefail
cd "$(dirname "$0")/.."
FILE=.doc-imports-check.ts
CONFIG=.doc-imports-check.tsconfig.json
trap 'rm -f "$FILE" "$CONFIG"' EXIT

python3 - "$FILE" <<'PY'
import glob, re, sys
pattern = re.compile(r'import\s+(?:type\s+)?\{([^}]*)\}\s+from\s+"(@earendil-works/pi-roam/v1[^"]*)"', re.S)
lines = []
for doc in sorted(set(glob.glob("docs/**/*.md", recursive=True))) + ["README.md"]:
    text = open(doc).read()
    for match in pattern.finditer(text):
        line = text[: match.start()].count("\n") + 1
        for item in match.group(1).split(","):
            name = re.sub(r"^type\s+", "", item.strip()).split(" as ")[0].strip()
            if re.fullmatch(r"[A-Za-z_$][\w$]*", name):
                lines.append(f'import {{ type {name} as _x{len(lines)} }} from "{match.group(2)}"; // {doc}:{line}')
open(sys.argv[1], "w").write("\n".join(lines) + "\nexport {};\n")
print(f"{len(lines)} imported names")
PY

echo "{ \"extends\": \"./tsconfig.json\", \"include\": [\"$FILE\", \"src/api/v1/web/css.d.ts\", \"src/api/v1/testing/in-page/built-ins.d.ts\"] }" >"$CONFIG"
if output=$(npx tsc -p "$CONFIG" 2>&1); then
	echo "doc imports: no misses"
	exit 0
fi
misses=0
while IFS= read -r error; do
	at=$(grep -o "^$FILE([0-9]*" <<<"$error" | grep -o "[0-9]*$" || true)
	if [ -n "$at" ]; then
		echo "$(sed -n "${at}p" "$FILE" | grep -o '// .*' | cut -c4-): ${error#*: }"
		misses=$((misses + 1))
	else
		echo "$error"
	fi
done <<<"$output"
echo "doc imports: $misses misses"
exit 1
