#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
archive=${1:?Pass the verified PostgreSQL Windows x64 zip}
expected=520c8c6f19abb3b31fa83ec5e486e2f769eedd7593d94e60a7cda8a5bfb4df91
actual=$(shasum -a 256 "$archive" | awk '{print $1}')
if [[ "$actual" != "$expected" ]]; then
  echo "PostgreSQL archive checksum mismatch" >&2
  exit 1
fi

scratch=$(mktemp -d)
trap 'rm -rf "$scratch"' EXIT
unzip -q "$archive" 'pgsql/bin/*' 'pgsql/lib/*' 'pgsql/share/*' 'pgsql/*license*.txt' -d "$scratch"
find "$scratch/pgsql/bin" -type f ! \( -name postgres.exe -o -name initdb.exe -o -name pg_ctl.exe -o -name pg_dump.exe -o -name pg_restore.exe -o -name pg_isready.exe -o -name psql.exe -o -name '*.dll' \) -delete
find "$scratch/pgsql/bin" -type f \( -name 'wx*.dll' -o -name 'testplug.dll' \) -delete
mkdir -p runtime/postgres
cp -R "$scratch/pgsql/bin" "$scratch/pgsql/lib" "$scratch/pgsql/share" "$scratch/pgsql/server_license.txt" "$scratch/pgsql/commandlinetools_3rd_party_licenses.txt" runtime/postgres/
