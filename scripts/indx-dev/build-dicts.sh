#!/usr/bin/env bash
# Build Kalico MCU firmware data dictionaries for offline (batch mode) testing.
# Runs inside the dev container. Output: /work/klipper/dict/<name>.dict
#
#   atmega2560      used by Kalico's own test suite (test/klippy/*.cfg)
#   stm32f446       BTT Octopus 1.1 (RatOS board btt-octopus-11)
#   bondtech_indx   INDX Smart Head (SAME51, USB) from board_configs/
set -euo pipefail

KLIPPER_DIR="${KLIPPER_DIR:-/work/klipper}"
RATOS_DIR="${RATOS_DIR:-/work/RatOS-configurator}"
DICT_DIR="$KLIPPER_DIR/dict"
BUILD_ROOT="/tmp/kalico-dict-build"
mkdir -p "$DICT_DIR" "$BUILD_ROOT"

build() {
	local name="$1" config="$2"
	echo "=== building $name from $config"
	rm -rf "$BUILD_ROOT/$name"
	mkdir -p "$BUILD_ROOT/$name"
	cp "$config" "$BUILD_ROOT/$name/.config"
	make -C "$KLIPPER_DIR" OUT="$BUILD_ROOT/$name/out/" \
		KCONFIG_CONFIG="$BUILD_ROOT/$name/.config" olddefconfig >/dev/null
	make -C "$KLIPPER_DIR" OUT="$BUILD_ROOT/$name/out/" \
		KCONFIG_CONFIG="$BUILD_ROOT/$name/.config" -j"$(nproc)" >/dev/null
	cp "$BUILD_ROOT/$name/out/klipper.dict" "$DICT_DIR/$name.dict"
	echo "    -> $DICT_DIR/$name.dict"
}

build atmega2560 "$KLIPPER_DIR/test/configs/atmega2560.config"
build stm32f446 "$RATOS_DIR/configuration/boards/btt-octopus-11/firmware.config"
build bondtech_indx "$KLIPPER_DIR/board_configs/bondtech_indx_usb.config"
