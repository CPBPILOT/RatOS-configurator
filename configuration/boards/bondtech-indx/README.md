# Bondtech INDX Smart Head (RatOS INDX Edition)

The INDX Smart Head's toolboard (a SAME51 on the INDX PCB) as a RatOS toolboard.

- **Firmware is prebuilt.** It needs C++20 (GCC 10 or newer), and RatOS's Bullseye images ship GCC 8.3. CI (`.github/workflows/indx-publish.yml`) builds it from the Kalico commit pinned in `configuration/moonraker.conf`, using `firmware.config` with the USB serial `bondtech-indx-t0`. It puts the binary and `build-info.txt` into `firmware/` in the deployment branch, so the host and the head firmware always come from the same commit.
- **Version.** `build-info.txt` and the head report the same version as the host's Klipper (`git describe` of the fork at the pinned commit, eg `v2026.12.00-5-g9248f2a5`). The fork carries Kalico's release tags for this.
- **Flashing** (`flash.sh`) uses Kalico's INDX flasher (`scripts/flash_usb.py -t indx -s 0x4000`). The first flash needs the CAN RESET jumper. Later updates restart the head into its bootloader over USB, so they don't.
- **Device name.** `98-bondtech-indx.rules` creates `/dev/RatOS/bondtech-indx-t0` while the firmware runs. RatOS's generic rule only matches boards whose USB manufacturer is "Klipper", and the INDX reports "Bondtech".
- **Pins.** Kalico's `[indx]` module owns the heater, temperature sensor and heatsink fan, so `toolboard-config.cfg` only lists the pins RatOS wires up (see `smartHead` in the board schema).

`board.webp` is resized from `images/bondtech-indx-pcb-pinout.jpg` in [BondtechAB/INDX](https://github.com/BondtechAB/INDX) (GPLv3, © Bondtech AB / Duet3D), as are the flashing steps in `board-definition.json`.
