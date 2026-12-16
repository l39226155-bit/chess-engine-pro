#!/usr/bin/env bash
#
# Downloads a pinned XcodeGen release into a cache directory.
# When the cache already contains the binary, nothing is downloaded.
#
#   bash scripts/install-xcodegen.sh .ci-tools/xcodegen
#
set -euo pipefail

VERSION="${XCODEGEN_VERSION:-2.49.1}"
DEST="${1:-.ci-tools/xcodegen}"
BIN="$DEST/bin/xcodegen"

if [[ -x "$BIN" ]]; then
    echo "XcodeGen $("$BIN" --version) restored from cache"
    exit 0
fi

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

URL="https://github.com/yonaskolb/XcodeGen/releases/download/${VERSION}/xcodegen.zip"
echo "Downloading XcodeGen ${VERSION} from ${URL}"
curl -fsSL --retry 3 --retry-delay 2 -o "$TMP/xcodegen.zip" "$URL"
unzip -q "$TMP/xcodegen.zip" -d "$TMP/extract"

if [[ ! -d "$TMP/extract/xcodegen" ]]; then
    echo "!! Unexpected XcodeGen archive layout" >&2
    exit 1
fi

rm -rf "$DEST"
mkdir -p "$(dirname "$DEST")"
mv "$TMP/extract/xcodegen" "$DEST"
chmod +x "$BIN"

if [[ ! -x "$BIN" ]]; then
    echo "!! XcodeGen binary missing after extraction" >&2
    exit 1
fi
echo "Installed XcodeGen $("$BIN" --version)"
