#!/usr/bin/env bash
# Git Bash on the Windows runner. Cache only the pinned archives, never an installed SDK.
set -euo pipefail

version=6.1.1.280
archive=ohos-sdk-windows-amd64.zip
base="https://github.com/ErBWs/ohos-sdk/releases/download/$version"
cd "$(cygpath -u "$RUNNER_TEMP")"
mkdir -p harmony-download
cd harmony-download
for file in "$archive.aa" "$archive.ab"; do
  if [[ ! -f "$file" ]]; then
    curl --fail --location --silent --show-error --retry 3 --output "$file" "$base/$file"
  fi
done
sha256sum --check --strict <<'SHA256'
022262b24279d46f597fdbb6a6ef890720ac36fbc6726ae5b9aa3be3e880b1c6  ohos-sdk-windows-amd64.zip.aa
d335c48eb7f4b72bfdf206fbf621b8e5962bba76729c893d7de58311b157c397  ohos-sdk-windows-amd64.zip.ab
SHA256

cat "$archive.aa" "$archive.ab" > "../$archive"
cd ..
7z x -bd -y "$archive" > /dev/null
tools="$(cygpath -am command-line-tools)"
echo "$tools/bin" >> "$GITHUB_PATH"
echo "$tools/tool/node" >> "$GITHUB_PATH"
echo "DEVECO_SDK_HOME=$tools/sdk" >> "$GITHUB_ENV"
