#!/usr/bin/env bash
# Build INDX Smart Head firmware from the Kalico tree with Kalico's CI toolchain.
#
# Output (in the klipper checkout):
#   out-indx/klipper.bin            firmware image to flash (bootloader 04d8:e483)
#   dict/bondtech_indx.dict         data dictionary (for batch-mode testing)
#
# Usage: scripts/indx-dev/build-indx-firmware.sh [path/to/klipper]   (run on the host)
set -euo pipefail

IMAGE="${RATOS_INDX_FW_IMAGE:-localhost/ratos-indx-fw:noble}"
SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
KLIPPER_DIR="$(cd -- "${1:-$SCRIPT_DIR/../../../klipper}" && pwd)"

if ! podman image exists "$IMAGE"; then
	echo "Building $IMAGE ..." >&2
	podman build -t "$IMAGE" -f "$SCRIPT_DIR/Containerfile.fw" "$SCRIPT_DIR"
fi

podman run --rm -v "$KLIPPER_DIR:/klipper" -w /klipper "$IMAGE" bash -c '
	set -euo pipefail
	arm-none-eabi-gcc --version | head -1
	CFG=/tmp/indx.config
	cp board_configs/bondtech_indx_usb.config "$CFG"
	make OUT=out-indx/ KCONFIG_CONFIG="$CFG" olddefconfig >/dev/null
	make OUT=out-indx/ KCONFIG_CONFIG="$CFG" -j"$(nproc)" >/dev/null
	mkdir -p dict
	cp out-indx/klipper.dict dict/bondtech_indx.dict
	echo "firmware:   out-indx/klipper.bin ($(stat -c %s out-indx/klipper.bin) bytes)"
	echo "dictionary: dict/bondtech_indx.dict"
	grep -o "\"version\": *\"[^\"]*\"" out-indx/klipper.dict | head -1
'
