#!/bin/bash
# Signs the app under the release's signing policy (ERNDL-1089, ERNDL-1326), from the innermost code outwards, and
# checks every signature it made. Before the first signature the app must:
#
#   - hold only files, folders and relative links that stay inside their folder (codesign writes where a link points);
#   - let every account enter the folders above Sparkle, which loads from there;
#   - carry the bundle id of the variant PI_VARIANT names (scripts/variant.sh) and, for a release, exactly the update
#     channel of PI_FEED_URL and PI_SPARKLE_PUBLIC_KEY, with Sparkle's other keys as App/Info.plist sets them;
#   - hold exactly the variant's LaunchAgent (scripts/launch-agent.sh);
#   - hold the pinned Node (scripts/pins/pins.env), the file that gets the JIT entitlements;
#   - hold native code (Mach-O, ELF, PE, found by content) only where it belongs: the app's executable, Sparkle's
#     framework, the payload's code of scripts/pins/payload-code.txt (each of its one architecture), and pi-env's
#     daemons for the other systems, which Pi Roam sends to the machines it reaches.
#
# Then it signs the payload's code (each with its identifier; Node with scripts/pins/node.entitlements), writes the
# payload's MANIFEST (each file's sha256 and size, which the app's copy checks), signs Sparkle's parts
# (scripts/pins/sparkle-code.txt) and the app (App/Pi.entitlements), verifies the whole bundle, and checks each
# signature: its identifier, its entitlements exactly as listed, and for a release the team, the hardened runtime and a
# secure timestamp.
#
# The identity is the one DEVELOPMENT_TEAM and CODE_SIGN_IDENTITY name (scripts/signing-identity.sh); neither signs ad
# hoc. A run that fails after its first signature leaves the app half signed: sign the unsigned app again.
#
#   ./scripts/sign-app.sh <app>
set -euo pipefail
unset CDPATH
[ $# = 1 ] || {
	echo "usage: sign-app.sh <app> (the identity: scripts/signing-identity.sh)" >&2
	exit 1
}
fail() {
	echo "sign-app: $*" >&2
	exit 1
}
[ ! -L "${1%/}" ] || fail "$1 is a link"
app="$(cd "$1" && pwd -P)"
cd "$(dirname "$0")/.."
source scripts/pins/pins.env
source scripts/signing-identity.sh
source scripts/variant.sh
source scripts/launch-agent.sh
load_variant || exit 1
load_launch_agent
load_signing_settings || exit 1
resolved="$(signing_identity)" || exit 1
identity="${resolved%% *}"
runtime="$app/Contents/Resources/runtime"
sparkle="$app/Contents/Frameworks/Sparkle.framework"

odd="$(find "$app" ! -type l ! -type f ! -type d -print -quit)"
[ -z "$odd" ] || fail "the bundle holds a special file: $odd"
while IFS= read -r -d '' link; do
	target="$(readlink "$link")"
	case "/$target/" in //* | */../*) fail "${link#"$app/"} points outside its folder: $target" ;; esac
done < <(find "$app" -type l -print0)
for folder in "$app" "$app/Contents" "$app/Contents/Frameworks"; do
	mode="$(stat -f %Lp "$folder")"
	[ $((8#$mode & 8#055)) = $((8#055)) ] || fail "$folder is $mode: another account cannot enter it"
done

if [ "$identity" != "-" ]; then
	info="$app/Contents/Info.plist"
	feed="${PI_FEED_URL:-}"
	key="${PI_SPARKLE_PUBLIC_KEY:-}"
	[[ "$feed" =~ ^https://[A-Za-z0-9.-]+(:[0-9]+)?(/|$) ]] || fail "PI_FEED_URL is no https URL with a host: '$feed'"
	[[ "$key" =~ ^[A-Za-z0-9+/]{43}=$ ]] || fail "PI_SPARKLE_PUBLIC_KEY is no 32-byte key in base64: '$key'"
	# Sparkle reads each value with its type: a key as data would print as its base64. `$(…)` would drop a trailing
	# newline, so the string's bytes are compared.
	is_string() {
		[ "$(plutil -type "$1" "$info" 2>/dev/null)" = string ] &&
			plutil -extract "$1" raw -n -o - "$info" | cmp -s - <(printf %s "$2")
	}
	value() { plutil -extract "$1" xml1 -o - "$2" 2>/dev/null; }
	# Top-level keys sit one tab deep in the XML form.
	sparkle_keys() { plutil -convert xml1 -o - "$1" | sed -n $'s|^\t<key>\\(SU[^<]*\\)</key>$|\\1|p' | LC_ALL=C sort; }
	is_string SUFeedURL "$feed" || fail "the app's feed is not PI_FEED_URL, as a string"
	is_string SUPublicEDKey "$key" || fail "the app's key is not PI_SPARKLE_PUBLIC_KEY, as a string"
	[ "$(sparkle_keys "$info")" = "$(sparkle_keys App/Info.plist)" ] ||
		fail "the app's Sparkle keys are not App/Info.plist's"
	for name in $(sparkle_keys App/Info.plist); do
		case "$name" in SUFeedURL | SUPublicEDKey) continue ;; esac
		[ "$(value "$name" "$info")" = "$(value "$name" App/Info.plist)" ] || fail "the app's $name is not App/Info.plist's"
	done
fi

[ -d "$runtime" ] || fail "$runtime is missing (scripts/build-app.sh puts it there)"
[ "$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$app/Contents/Info.plist")" = "$bundle_id" ] ||
	fail "the app's bundle id is not $bundle_id"
echo "$NODE_BINARY_SHA256  $runtime/node/bin/node" | shasum -a 256 -c - >/dev/null 2>&1 ||
	fail "node/bin/node is not the pinned Node $NODE_VERSION"
cmp -s <(launch_agent) "$app/$launch_agent_file" ||
	fail "$launch_agent_file is not the variant's LaunchAgent (scripts/launch-agent.sh writes it)"
# The manifest's lines cannot hold a newline, and shasum escapes a backslash.
odd="$(find "$runtime" \( -name $'*\n*' -o -name '*\\*' \) -print -quit)"
[ -z "$odd" ] || fail "a payload path holds a newline or a backslash: $odd"
for entitlements in App/Pi.entitlements scripts/pins/node.entitlements; do
	plutil -lint -s "$entitlements" || fail "$entitlements is no valid property list"
done

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
grep -v -e '^#' -e '^$' scripts/pins/payload-code.txt >"$work/code"
# Every native file of the bundle, `<kind>\t<path in the app>`, by its first bytes: a thin Mach-O file's magic in
# either byte order; a universal one's 0xcafebabe or 0xcafebabf followed by 1 to 24 architectures (Java's class files
# share the magic, with a version of 45 or more next); ELF's 0x7f "ELF"; PE's "MZ" with "PE\0\0" at the offset its
# header names.
(cd "$app" && find . -type f -print0) | APP="$app" perl -0 -ne '
	chomp;
	open(my $file, "<:raw", "$ENV{APP}/$_") or next;
	my $read = read($file, my $head, 64) // 0;
	my $kind = "";
	if ($read >= 4) {
		my ($big, $count) = unpack("N N", $head . "\0" x 8);
		my $little = unpack("V", $head);
		if (($big & 0xfffffffe) == 0xfeedface || ($little & 0xfffffffe) == 0xfeedface) { $kind = "mach-o"; }
		elsif ($read >= 8 && ($big == 0xcafebabe || $big == 0xcafebabf) && $count >= 1 && $count <= 24) {
			$kind = "mach-o";
		}
		elsif (substr($head, 0, 4) eq "\x7fELF") { $kind = "elf"; }
		elsif ($read >= 64 && substr($head, 0, 2) eq "MZ") {
			my ($at, $pe) = (unpack("V", substr($head, 0x3c, 4)), "");
			$kind = "pe" if seek($file, $at, 0) && read($file, $pe, 4) == 4 && $pe eq "PE\0\0";
		}
	}
	close $file;
	print "$kind\t", substr($_, 2), "\n" if $kind ne "";
' | LC_ALL=C sort -t $'\t' -k2 >"$work/native"
payload=Contents/Resources/runtime
daemons="$payload/pi-roam/node_modules/@earendil-works/pi-env/bin"
while IFS=$'\t' read -r kind path; do
	case "$kind $path" in
		"mach-o Contents/MacOS/$product_name" | "mach-o Contents/Frameworks/Sparkle.framework/"*) continue ;;
		"mach-o $payload/"*) grep -qxF -- "${path#"$payload/"}" <(cut -f1 "$work/code") && continue ;;
		"elf $daemons/pi-env-linux-"*/pi-env | "elf $daemons/pi-env-android-"*/pi-env) continue ;;
		"pe $daemons/pi-env-windows-"*/pi-env.exe) continue ;;
	esac
	fail "native code where none belongs ($kind): $path"
done <"$work/native"
while IFS=$'\t' read -r path _ architecture; do
	[ -f "$runtime/$path" ] || fail "$path is missing"
	[ "$(lipo -archs "$runtime/$path" 2>/dev/null)" = "$architecture" ] || fail "$path is no Mach-O file of $architecture"
done <"$work/code"

# Each signature asks Apple's timestamp service for a release (scripts/bounded: a stalled request fails the run).
sign=(scripts/bounded 300 codesign --force --sign "$identity")
if [ "$identity" != "-" ]; then sign+=(--options runtime --timestamp); fi
while IFS=$'\t' read -r path suffix _; do
	options=(--identifier "$bundle_id.$suffix")
	if [ "$path" = node/bin/node ]; then options+=(--entitlements scripts/pins/node.entitlements); fi
	"${sign[@]}" "${options[@]}" "$runtime/$path"
done <"$work/code"

# One line per payload file in byte order of its path, `<sha256> <size> <path>`, listed before MANIFEST exists.
(cd "$runtime" && rm -f MANIFEST && find . -type f -print0 | LC_ALL=C sort -z >"$work/list")
(cd "$runtime" && xargs -0 shasum -a 256 <"$work/list" | cut -c1-64 >"$work/hashes")
(cd "$runtime" && xargs -0 stat -f '%z %N' <"$work/list" | sed 's| \./| |' >"$work/sizes")
paste -d' ' "$work/hashes" "$work/sizes" >"$runtime/MANIFEST"
chmod 644 "$runtime/MANIFEST"

grep -v -e '^#' -e '^$' scripts/pins/sparkle-code.txt >"$work/sparkle"
while read -r part; do "${sign[@]}" "$sparkle/$part"; done <"$work/sparkle"
"${sign[@]}" --entitlements App/Pi.entitlements "$app"
scripts/bounded 600 codesign --verify --deep --strict "$app"

# Fails unless $1 is signed as $2 (its identifier, or "-" for any) with exactly the entitlements of the file $3 (none
# without it), and for a release by the team with the hardened runtime and a secure timestamp. Read whole first: `grep
# -q` would stop reading at its match, and codesign, cut off, would fail the pipe.
signed_as() {
	local details found expected="" flags
	details="$(codesign -dvv "$1" 2>&1)" || fail "$1 has no signature"
	[ "$2" = - ] || [ "$(sed -n 's/^Identifier=//p' <<<"$details")" = "$2" ] || fail "$1 is not signed as $2"
	found="$(codesign -d --entitlements - --xml "$1" 2>/dev/null)" || fail "$1's entitlements cannot be read"
	if [ -n "$found" ]; then found="$(plutil -convert xml1 -o - - <<<"$found")"; fi
	if [ -n "${3:-}" ]; then expected="$(plutil -convert xml1 -o - "$3")"; fi
	[ "$found" = "$expected" ] || fail "$1's entitlements are not ${3:-none}"
	[ "$identity" != "-" ] || return 0
	[ "$(sed -n 's/^TeamIdentifier=//p' <<<"$details")" = "$DEVELOPMENT_TEAM" ] ||
		fail "$1 is not signed by $DEVELOPMENT_TEAM"
	flags="$(sed -n 's/^CodeDirectory .*flags=[^(]*(\([^)]*\)).*/\1/p' <<<"$details")"
	case ",$flags," in *,runtime,*) ;; *) fail "$1 lacks the hardened runtime" ;; esac
	grep -q '^Timestamp=' <<<"$details" || fail "$1 has no secure timestamp"
}
while IFS=$'\t' read -r path suffix _; do
	if [ "$path" = node/bin/node ]; then
		signed_as "$runtime/$path" "$bundle_id.$suffix" scripts/pins/node.entitlements
	else
		signed_as "$runtime/$path" "$bundle_id.$suffix"
	fi
done <"$work/code"
while read -r part; do signed_as "$sparkle/$part" -; done <"$work/sparkle"
signed_as "$app" "$bundle_id" App/Pi.entitlements
echo "signed $app (${resolved#* })"
