#!/usr/bin/env bash
set -euo pipefail

if [ $# -ne 1 ]; then
  echo "Usage: $0 <node-major-version>" >&2
  exit 1
fi

major="$1"
case "$(uname -m)" in
  x86_64) arch=x64 ;;
  aarch64) arch=arm64 ;;
  *) echo "Unsupported architecture: $(uname -m)" >&2; exit 1 ;;
esac

base="https://nodejs.org/dist/latest-v${major}.x"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

curl -fsSL -o "$work/SHASUMS256.txt" "$base/SHASUMS256.txt"
line=$(grep -E "  node-v${major}\.[0-9]+\.[0-9]+-linux-${arch}\.tar\.gz$" "$work/SHASUMS256.txt")
file="${line##*  }"

curl -fsSL -o "$work/$file" "$base/$file"
(cd "$work" && echo "$line" | sha256sum --check --strict -)

tar -xzf "$work/$file" --strip-components=1 -C /usr/local \
  --exclude CHANGELOG.md --exclude LICENSE --exclude README.md
node --version
npm --version
