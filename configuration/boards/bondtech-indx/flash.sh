#!/usr/bin/env bash
# Flash the Bondtech INDX Smart Head with the prebuilt firmware in ./firmware/.
#
# CI builds that firmware from the Kalico commit the printer runs (see firmware.config and
# .github/workflows/indx-publish.yml), because it needs a newer compiler than RatOS images
# have. Flashing uses Kalico's own INDX flasher, the same thing Bondtech's
# `make flash FLASH_DEVICE=04d8:e483` runs: patch the image CRC, then dfu-util.
#
# The head is found automatically, in this order:
#   1. /dev/RatOS/bondtech-indx-t0: running RatOS firmware. The flasher asks it to restart
#      into its bootloader, so updates don't need the CAN RESET jumper.
#   2. /dev/serial/by-id/usb-Bondtech_INDX_*: running firmware flashed by hand (chip ID serial).
#   3. USB ID 04d8:e483: the bootloader (CAN RESET jumper fitted), for the first flash.
if [ "$EUID" -ne 0 ]; then
	echo "ERROR: Please run as root"
	exit 1
fi

SCRIPT_DIR=$( cd -- "$( dirname -- "${BASH_SOURCE[0]}" )" &> /dev/null && pwd )
# shellcheck source=./configuration/scripts/environment.sh
source "$SCRIPT_DIR/../../scripts/environment.sh"

BOARD_SERIAL_PATH=/dev/RatOS/bondtech-indx-t0
BOOTLOADER_ID=04d8:e483
FIRMWARE="$SCRIPT_DIR/firmware/firmware-bondtech-indx.bin"
FLASHER="${KLIPPER_DIR}/scripts/flash_usb.py"

if [ ! -f "$FIRMWARE" ]; then
	echo "ERROR: Prebuilt INDX firmware not found at $FIRMWARE."
	echo "It is built by CI and only included in RatOS INDX Edition deployments."
	exit 1
fi
if ! grep -q '"indx"' "$FLASHER" 2>/dev/null; then
	echo "ERROR: $FLASHER can't flash the INDX. RatOS INDX Edition needs Kalico at ${KLIPPER_DIR}."
	exit 1
fi
if ! command -v dfu-util > /dev/null; then
	echo "ERROR: dfu-util is not installed."
	exit 1
fi

device=""
mode=""
if [ -e "$BOARD_SERIAL_PATH" ]; then
	device="$BOARD_SERIAL_PATH"
	mode="firmware"
else
	for d in /dev/serial/by-id/usb-Bondtech_INDX_*; do
		if [ -e "$d" ]; then
			device="$d"
			mode="firmware"
			break
		fi
	done
fi
if [ -z "$device" ]; then
	count=$(lsusb -d "$BOOTLOADER_ID" | wc -l)
	if [ "$count" -gt 1 ]; then
		echo "ERROR: $count INDX devices found. Connect only the one to flash."
		exit 1
	fi
	if [ "$count" -eq 0 ]; then
		echo "ERROR: No INDX Smart Head found."
		echo "Check that the CAN/USB switches on the INDX PCB and the Link Board are both set to USB,"
		echo "that the Link Board has 24V power, and that its USB cable goes to the Raspberry Pi."
		echo "For a first flash, fit the CAN RESET jumper before powering on."
		exit 1
	fi
	device="$BOOTLOADER_ID"
	mode="bootloader"
fi

# The flasher writes the CRC into the image, so flash a copy: the original stays unchanged,
# and git-tracked like the rest of the deployment.
workdir=$(mktemp -d)
trap 'rm -rf "$workdir"' EXIT
cp "$FIRMWARE" "$workdir/klipper.bin"

echo "Flashing $(basename "$FIRMWARE") to the INDX Smart Head at $device"
if [ -f "$SCRIPT_DIR/firmware/build-info.txt" ]; then
	cat "$SCRIPT_DIR/firmware/build-info.txt"
fi
service klipper stop
pushd "${KLIPPER_DIR}" > /dev/null || exit 1
python3 "$FLASHER" -t indx -s 0x4000 -d "$device" --no-sudo "$workdir/klipper.bin"
retVal=$?
popd > /dev/null || exit 1

if [ $retVal -eq 0 ]; then
	if [ "$mode" = "bootloader" ]; then
		echo "Flashing successful. Power off, remove the CAN RESET jumper and power on again."
	else
		# Wait for the new firmware to come back up under its RatOS name
		for _ in $(seq 1 20); do
			[ -e "$BOARD_SERIAL_PATH" ] && break
			sleep 1
		done
		if [ -e "$BOARD_SERIAL_PATH" ]; then
			echo "Flashing successful."
		else
			echo "Flashing finished, but the head did not come back at $BOARD_SERIAL_PATH. Power cycle it and check again."
			retVal=1
		fi
	fi
else
	echo "Flashing failed."
fi
service klipper start
exit $retVal
