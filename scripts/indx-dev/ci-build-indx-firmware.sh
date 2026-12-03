#!/usr/bin/env bash
# Build the prebuilt INDX Smart Head firmware that ships in the deployment, exactly as the
# configurator would compile it for toolhead T0 if the printer's compiler could build C++20:
# configuration/boards/bondtech-indx/firmware.config with the USB serial stamped to
# "<board id>-t0" (see compileFirmware() and getBoardChipId()).
#
# Needs an arm-none-eabi toolchain with C++20 support (Kalico's CI uses Ubuntu 24.04's
# gcc-arm-none-eabi 13.2 plus libstdc++-arm-none-eabi-newlib).
#
# Usage: ci-build-indx-firmware.sh <klipper checkout> <output dir>
# Output: <output dir>/<firmwareBinaryName> and <output dir>/build-info.txt
set -euo pipefail

REPO_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)"
BOARD_DIR="$REPO_DIR/configuration/boards/bondtech-indx"
KLIPPER_DIR="$(cd -- "$1" && pwd)"
OUT_DIR="$2"

BOARD_ID=$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["id"])' "$BOARD_DIR/board-definition.json")
BINARY=$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["firmwareBinaryName"])' "$BOARD_DIR/board-definition.json")
SERIAL="${BOARD_ID}-t0"

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
cfg="$work/indx.config"
cp "$BOARD_DIR/firmware.config" "$cfg"
sed -i -E "s/^CONFIG_USB_SERIAL_NUMBER=\".*\"$/CONFIG_USB_SERIAL_NUMBER=\"${SERIAL}\"/" "$cfg"

make -C "$KLIPPER_DIR" OUT="$work/out/" KCONFIG_CONFIG="$cfg" olddefconfig > /dev/null
# The settings that matter must have survived olddefconfig
for want in "CONFIG_USB_SERIAL_NUMBER=\"${SERIAL}\"" 'CONFIG_WANT_INDX_HEATER=y' 'CONFIG_USB_VENDOR_ID=0x04d8' 'CONFIG_USB_DEVICE_ID=0xe483' 'CONFIG_FLASH_APPLICATION_ADDRESS=0x4000'; do
	grep -q -x -F "$want" "$cfg" || { echo "ERROR: $want missing from the final config" >&2; exit 1; }
done
if grep -q -x 'CONFIG_USB_SERIAL_NUMBER_CHIPID=y' "$cfg"; then
	echo "ERROR: the chip ID serial is enabled; RatOS needs the fixed serial ${SERIAL}" >&2
	exit 1
fi
make -C "$KLIPPER_DIR" OUT="$work/out/" KCONFIG_CONFIG="$cfg" -j"$(nproc)" > /dev/null

mkdir -p "$OUT_DIR"
cp "$work/out/klipper.bin" "$OUT_DIR/$BINARY"
version=$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["version"])' "$work/out/klipper.dict")
{
	echo "Firmware:  $BINARY ($(stat -c %s "$OUT_DIR/$BINARY") bytes, sha256 $(sha256sum "$OUT_DIR/$BINARY" | cut -d' ' -f1))"
	echo "Version:   $version"
	echo "Kalico:    $(git -C "$KLIPPER_DIR" rev-parse HEAD)"
	echo "USB:       04d8:e483 serial ${SERIAL}"
	echo "Compiler:  $(arm-none-eabi-gcc --version | head -1)"
} > "$OUT_DIR/build-info.txt"
cat "$OUT_DIR/build-info.txt"
