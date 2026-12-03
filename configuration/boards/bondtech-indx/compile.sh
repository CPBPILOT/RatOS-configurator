#!/usr/bin/env bash
# The INDX Smart Head firmware isn't compiled on the printer (it needs C++20, which the
# compiler on RatOS images can't build). CI builds it and ships it in ./firmware/; this
# only puts a copy where compiled firmware normally goes.
if [ "$EUID" -ne 0 ]; then
	echo "ERROR: Please run as root"
	exit 1
fi

SCRIPT_DIR=$( cd -- "$( dirname -- "${BASH_SOURCE[0]}" )" &> /dev/null && pwd )
# shellcheck source=./configuration/scripts/environment.sh
source "$SCRIPT_DIR/../../scripts/environment.sh"

FIRMWARE="$SCRIPT_DIR/firmware/firmware-bondtech-indx.bin"
DEST="${RATOS_PRINTER_DATA_DIR}/config/firmware_binaries"

if [ ! -f "$FIRMWARE" ]; then
	echo "ERROR: Prebuilt INDX firmware not found at $FIRMWARE."
	echo "It is built by CI and only included in RatOS INDX Edition deployments."
	exit 1
fi
mkdir -p "$DEST"
cp -f "$FIRMWARE" "$DEST/"
chown -R "${RATOS_USERNAME}:${RATOS_USERGROUP}" "$DEST"
echo "Using prebuilt firmware $FIRMWARE"
