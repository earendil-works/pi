#!/usr/bin/python3 -I
# Reads a Sparkle appcast for scripts/appcast.sh and publish-app.sh (ERNDL-1384) and prints its enclosures, one per
# line, tab-separated, in the feed's order:
#
#   item   <version> <url> <length> <edSignature> <minimumSystemVersion>
#   delta  <version> <url> <length> <edSignature> <deltaFrom>
#
# `item` is an item's own archive, `delta` one of the deltas listed under the item before it (its version the item's). A
# missing value prints as `-`, so the caller's checks see it; an empty value or one holding a tab or a newline, an item
# without a version or an enclosure, or a feed that is no RSS channel fails with "appcast-feed: …" and exit 1. Python
# for one reader that knows the feed's namespaces and prints fields it checked; /usr/bin/python3 comes with Xcode's
# tools and runs isolated (-I), as the job that runs it holds the Sparkle key. appcast.sh reads a feed only after its
# signature verified.
#
#   /usr/bin/python3 -I scripts/appcast-feed.py <appcast.xml>
import sys
import xml.etree.ElementTree as ElementTree

SPARKLE = "{http://www.andymatuschak.org/xml-namespaces/sparkle}"


def fail(reason):
    print(f"appcast-feed: {reason}", file=sys.stderr)
    sys.exit(1)


def field(value):
    if value is None:
        return "-"
    if "\t" in value or "\n" in value or value == "":
        fail(f"a value that cannot be printed as a field: {value!r}")
    return value


def enclosure(kind, version, element, extra=()):
    values = [element.get("url"), element.get("length"), element.get(f"{SPARKLE}edSignature"), *extra]
    print("\t".join([kind, version, *map(field, values)]))


def main():
    if len(sys.argv) != 2:
        fail("usage: appcast-feed.py <appcast.xml>")
    try:
        root = ElementTree.parse(sys.argv[1]).getroot()
    except (OSError, ElementTree.ParseError) as error:
        fail(f"{sys.argv[1]} cannot be read: {error}")
    channel = root.find("channel")
    if root.tag != "rss" or channel is None:
        fail(f"{sys.argv[1]} is no RSS channel")
    for item in channel.findall("item"):
        version = item.findtext(f"{SPARKLE}version")
        archive = item.find("enclosure")
        if version is None or archive is None:
            fail("an item without a sparkle:version or an enclosure")
        enclosure("item", field(version), archive, [item.findtext(f"{SPARKLE}minimumSystemVersion")])
        for delta in item.findall(f"{SPARKLE}deltas/enclosure"):
            enclosure("delta", version, delta, [delta.get(f"{SPARKLE}deltaFrom")])


main()
