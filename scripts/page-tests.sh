#!/bin/sh
# Runs the page tests on a copy of the plugin: the Pi Roam under test lies in the plugin's own node_modules, and a build
# refuses to read its API from inside the plugin's folder.
set -e
copy=$(mktemp -d)
trap 'rm -rf "$copy"' EXIT
tar -C "$(dirname "$0")/.." --exclude=./node_modules -cf - . | tar -C "$copy" -xf -
ln -s "$(cd "$(dirname "$0")/.." && pwd)/node_modules" "$copy/node_modules"
cd "$copy"
node --disable-warning=ExperimentalWarning --import @earendil-works/pi-roam/v1/testing/register --test \
	--test-timeout=120000 --test-force-exit "test/*.test.tsx"
