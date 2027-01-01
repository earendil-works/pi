#!/bin/bash
# Ends the trial: stops its Pi and deletes its folder ~/pi-1.13-try. Quit the app Pi Roam Dev first. Nothing else is touched.
set -euo pipefail
home=$HOME/pi-1.13-try
if [ -d "$home" ]; then
	for runtime in "$home/Library/Application Support/Pi/runtime"/*/; do
		node=$runtime/node/bin/node
		[ -x "$node" ] || continue
		HOME=$home CFFIXED_USER_HOME=$home "$node" "$runtime/pi-roam/node_modules/@earendil-works/pi-roam/dist/pi-roam.js" stop || true
		break
	done
	rm -rf "${HOME:?}/pi-1.13-try"
fi
echo "The trial's Pi is gone. Move this folder to the Trash too."
