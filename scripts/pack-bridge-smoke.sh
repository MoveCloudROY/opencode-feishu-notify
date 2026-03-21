#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BRIDGE_DIR="$ROOT_DIR/packages/feishu-bridge"

bun run build:bridge

PACK_OUTPUT="$(cd "$BRIDGE_DIR" && npm pack --json)"
TARBALL_NAME="$(node -e 'const raw = process.argv[1]; const idx = raw.indexOf("[\n"); if (idx === -1) { throw new Error(`Could not parse npm pack output: ${raw}`); } const meta = JSON.parse(raw.slice(idx)); process.stdout.write(meta[0].filename);' "$PACK_OUTPUT")"
TARBALL_PATH="$BRIDGE_DIR/$TARBALL_NAME"

TMP_INSTALL_DIR="$(mktemp -d)"
cleanup() {
  rm -rf "$TMP_INSTALL_DIR"
  rm -f "$TARBALL_PATH"
}
trap cleanup EXIT

npm install --prefix "$TMP_INSTALL_DIR" "$TARBALL_PATH"
node "$TMP_INSTALL_DIR/node_modules/.bin/opencode-bridge" --help
