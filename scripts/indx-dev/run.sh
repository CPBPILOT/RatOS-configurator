#!/usr/bin/env bash
# Run a command inside the RatOS INDX dev container.
#
# The parent directory of this repository (the folder holding RatOS-configurator,
# klipper, INDX, ...) is mounted at /work, so paths look like:
#   /work/klipper              Kalico source (CPBPILOT/klipper, indx/v2.1.x)
#   /work/RatOS-configurator   this repository
#
# Examples:
#   scripts/indx-dev/run.sh setup-venv          # create/refresh the Python venv
#   scripts/indx-dev/run.sh build-dicts         # build MCU data dictionaries
#   scripts/indx-dev/run.sh bash                # interactive shell
#   scripts/indx-dev/run.sh 'cd /work/klipper && pytest test/test_bed_mesh.py'
set -euo pipefail

IMAGE="${RATOS_INDX_DEV_IMAGE:-localhost/ratos-indx-dev:bullseye}"
VENV_VOLUME="${RATOS_INDX_DEV_VENV:-ratos-indx-venv}"
SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
REPO_DIR="$(cd -- "$SCRIPT_DIR/../.." && pwd)"
WORK_DIR="$(cd -- "$REPO_DIR/.." && pwd)"

if ! podman image exists "$IMAGE"; then
	echo "Building $IMAGE ..." >&2
	podman build -t "$IMAGE" "$SCRIPT_DIR"
fi

tty_flags=()
if [ -t 0 ] && [ -t 1 ]; then
	tty_flags=(-it)
fi

cmd="${1:-bash}"
case "$cmd" in
	setup-venv)
		cmd="bash /work/RatOS-configurator/scripts/indx-dev/setup-venv.sh"
		;;
	build-dicts)
		cmd="bash /work/RatOS-configurator/scripts/indx-dev/build-dicts.sh"
		;;
esac

exec podman run --rm "${tty_flags[@]}" \
	-v "$WORK_DIR:/work" \
	-v "$VENV_VOLUME:/opt/venv" \
	-w /work \
	"$IMAGE" bash -c "$cmd"
# (not a login shell: /etc/profile would reset PATH and hide the venv)
