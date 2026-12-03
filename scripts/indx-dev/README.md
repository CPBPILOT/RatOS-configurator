# RatOS INDX dev container

A podman image that matches the software on a RatOS v2.1 printer (Debian 11 "Bullseye", Python 3.9) and adds the ARM and AVR cross compilers. It lets you build firmware dictionaries, run Kalico's test suite, and load RatOS configs in Kalico's batch mode, all on a PC with no printer attached.

## Expected layout

The folder that holds this repository is mounted at `/work` inside the container:

```
~/Projects/
├── RatOS-configurator/   (this repo, branch indx/v2.1.x)  -> /work/RatOS-configurator
├── klipper/              (CPBPILOT/klipper, branch indx/v2.1.x = Kalico + RatOS patches) -> /work/klipper
└── INDX/                 (CPBPILOT/INDX)                  -> /work/INDX
```

## Usage

```bash
scripts/indx-dev/run.sh setup-venv     # once: Python 3.9 venv with Kalico + RatOS requirements
scripts/indx-dev/run.sh build-dicts    # MCU dictionaries -> klipper/dict/
scripts/indx-dev/run.sh 'cd /work/klipper && pytest -q test/test_bed_mesh.py'
scripts/indx-dev/run.sh bash           # interactive shell
```

The image builds itself on first use (`localhost/ratos-indx-dev:bullseye`). The venv lives on the podman volume `ratos-indx-venv`; delete the volume to start fresh (`podman volume rm ratos-indx-venv`).

## Smoke test: RatOS on Kalico, no hardware

```bash
scripts/indx-dev/smoke-test.sh            # G28, Z tilt + 900-point mesh, START_PRINT → print → END_PRINT
```

This runs `fixtures/v-core-3-500-octopus` (a configurator-generated V-Core 3 500 / Octopus config using a generic probe) through Kalico in batch mode with RatOS's klippy extensions installed, as on a printer. Logs go to `../.indx-batch-logs/`. To run your own config or G-code:

```bash
scripts/indx-dev/batch-ratos.sh <config-dir> <file.gcode> [-d indxmcu=/work/klipper/dict/bondtech_indx.dict]
```

Batch mode has some limits. Heaters read 0 °C (temperature waits are skipped, so the fixture sets `min_extrude_temp: 0`), and probes "trigger" wherever a probing move starts, so probe *values* are meaningless (nozzle priming is disabled in the fixture). Call `ENSURE_CRITICAL_RATOS_INIT` first in test G-code, because batch mode runs G-code before RatOS's start-up timer fires.

## INDX config test

```bash
scripts/indx-dev/indx-batch-test.sh       # generate a V-Core 3 500 + INDX config, then startup / home / print with tool changes
```

This generates the config from `src/__tests__/fixtures/v-core-3-500-indx.json` with the configurator, then runs it through Kalico against the Octopus and INDX dictionaries. The print scenario uses a copy with test-only calibration values (load cell, INDX heater, docks). Batch mode can't simulate the load cell's force curve, so probing after homing reports `TapValidationError`; that's expected. `batch-ratos.sh` copies G-code responses into `klippy.log` as `gcode response: ...` lines, because batch mode otherwise loses them.

## INDX head firmware

```bash
scripts/indx-dev/build-indx-firmware.sh      # -> klipper/out-indx/klipper.bin, klipper/dict/bondtech_indx.dict
```

This uses a second image, `localhost/ratos-indx-fw:noble` (Ubuntu 24.04, GCC 13.2), which is the same toolchain Kalico's CI uses. The INDX firmware is C++20, so it can't be built with the Bullseye compiler.

## Notes

- Debian 11 reached end of life in August 2026. Its security mirror is being emptied, so the image avoids packages that only exist there.
- The Bullseye ARM compiler is GCC 8.3. That is enough for normal boards, but **too old for the INDX head firmware** (C++20). See `docs/indx/PLAN.md`, Risk 2.
