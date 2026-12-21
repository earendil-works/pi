#!/bin/sh
# The `pi-roam` command of the command-line install (docs/install.md "On disk"), `bin/pi-roam` in the Pi Roam piece
# (scripts/install-pieces.ts): follows the links to its own path once, so it runs the build `current` names when it
# starts, then runs that build's Node on its Pi Roam. It sets no variable: the build's links (`pi-env`, and `node` for
# esbuild's binary) are how Pi Roam finds the daemons and esbuild, so nothing of the launcher reaches the agent's
# commands.
set -eu
self=$0
while [ -L "$self" ]; do
	target=$(readlink "$self")
	case $target in
		/*) self=$target ;;
		*) self=$(dirname "$self")/$target ;;
	esac
done
build=$(CDPATH='' cd -P "$(dirname "$self")/.." && pwd)
exec "$build/node/bin/node" "$build/node_modules/@earendil-works/pi-roam/dist/pi-roam.js" "$@"
