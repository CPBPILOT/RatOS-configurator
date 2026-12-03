#!/usr/bin/env bash
# Run the configurator's CI checks locally (same as .github/workflows/ci.yml):
# Node 20 + pnpm 9.1, Klipper = ../klipper (Kalico, indx/v2.1.x), Moonraker clone.
#
# Usage (on the host): scripts/indx-dev/ci-test.sh [vitest args...]
#   eg: scripts/indx-dev/ci-test.sh                       # whole suite
#       scripts/indx-dev/ci-test.sh __tests__/foo.test.ts  # one file
set -euo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
REPO_DIR="$(cd -- "$SCRIPT_DIR/../.." && pwd)"
WORK_DIR="$(cd -- "$REPO_DIR/.." && pwd)"
REPO_NAME="$(basename "$REPO_DIR")"
DEPS="$WORK_DIR/.ci-deps"

mkdir -p "$DEPS"
if [ ! -d "$DEPS/moonraker/.git" ]; then
	git clone -q --depth 1 https://github.com/Arksine/moonraker.git "$DEPS/moonraker"
fi

# Same variables ci.yml writes to src/.env.local, with container paths
cat > "$REPO_DIR/src/.env.local" <<EOF
RATOS_CONFIGURATION_PATH=/work/$REPO_NAME/configuration
KLIPPER_CONFIG_PATH=/work/.ci-deps/config
RATOS_SCRIPT_DIR=/work/$REPO_NAME/src/scripts
KLIPPER_DIR=/work/klipper
KLIPPER_ENV=/work/.ci-deps/klippy-env
MOONRAKER_DIR=/work/.ci-deps/moonraker
LOG_FILE=/work/.ci-deps/ratos-configurator.log
RATOS_DATA_DIR=/work/.ci-deps/ratos-data
EOF

# INDX_DUMP_DIR (a /work/... path): indx-config.test.ts writes the generated config there
exec podman run --rm -v "$WORK_DIR:/work" -v ratos-indx-pnpm-store:/pnpm-store \
	${INDX_DUMP_DIR:+-e INDX_DUMP_DIR="$INDX_DUMP_DIR"} \
	-w "/work/$REPO_NAME/src" docker.io/library/node:20-bookworm bash -c '
	set -e
	corepack enable >/dev/null 2>&1
	corepack prepare pnpm@9.1.0 --activate >/dev/null 2>&1
	pnpm config set store-dir /pnpm-store >/dev/null
	pnpm install --frozen-lockfile --reporter=silent
	pnpm exec vitest run '"$*"'
'
