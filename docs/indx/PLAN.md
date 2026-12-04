# RatOS + Bondtech INDX: Implementation Plan

Version 0.3 · 2026-12-02 · Status: **Phase 1 nearly done; next is the build pipeline and the alpha image**

**TL;DR:** We're building our own RatOS image, "RatOS INDX", that runs Bondtech's INDX tool changer and sets it up through the RatOS web wizard. Following Bondtech's recommendation it runs on **Kalico** (a Klipper fork with INDX support built in) instead of RatOS's own December 2024 Klipper. An early **alpha image** goes onto a fresh SD card as soon as RatOS-on-Kalico is validated; after that, INDX features arrive through Mainsail's normal update button, and a release image is built at the end. The current SD card stays untouched as the fallback.

---

## 1. Goal and decisions

A RatOS edition that:

- runs a Bondtech INDX (Smart Head, Link Board, passive tools, Eddy Current Scanner);
- sets INDX up in the RatOS configurator wizard like any other RatOS toolhead: flash the head, choose hardware, configure tools and docks;
- guides INDX calibration in the browser;
- updates through Mainsail's update manager like stock RatOS;
- can be built as an SD-card image;
- **installs exactly like RatOS today:** download the image from GitHub Releases, flash it (Raspberry Pi Imager / balenaEtcher), boot, open `http://<printer>/configure` and follow the wizard;
- is **configurable for other people's machines**: number of tools, docks at the front or rear, dock positions. Nothing is hard-coded to one printer.

Decisions (2026-12-02):

| Topic | Decision |
|---|---|
| First target machine | Rat Rig V-Core 3.0 500, stock CoreXY, MFBS FFG mod, **BTT Octopus V1.1 (STM32F446)**, physical X/Y endstops (X at 0, Y at 500/rear), ADXL345 on the Octopus |
| Host | **Raspberry Pi 4 (4 GB) on the 32-bit RatOS image** (Raspbian 11 Bullseye, Python 3.9.2) |
| Software on the printer today (2026-12-02) | configurator `v2.1.0-RC3-31` on the old `v2.1.x-deployment` branch (it never moved to upstream's `v2.1.x-deployment-2` line); Klipper mainline `b7233d119` (Dec 2024); Moonraker v0.9.3; beacon_klipper v2.0.0-34 |
| Toolhead | Bondtech INDX Smart Head with **6 tools, docks at the front**, plus the INDX Eddy Current Scanner. Replaces the current EVA2 + Rapido + Orbiter + Beacon H. |
| Firmware | **Kalico** (Bondtech's recommendation). RatOS's Klipper patches are carried on top. |
| Base RatOS version | upstream **v2.1.3** |
| Delivery | **Our own image** (`CPBPILOT/RatOS`) on a **new SD card**. The current card is left untouched as the fallback. |
| Printer config | **Generated fresh** by the wizard. INDX shrinks the usable area (docks, per-tool offsets), so old values aren't carried over. |
| Scope | Personal first; built so it can be shared |

## 2. How RatOS is put together

| Layer | Repo | What it is |
|---|---|---|
| OS image | `CPBPILOT/RatOS` (fork of `Rat-OS/RatOS`) | CustomPiOS scripts that build the SD image. No printer logic. |
| Configurator + configuration | `CPBPILOT/RatOS-configurator` (fork) | The Next.js wizard **and** `configuration/` (Klipper macros, printer/board/hotend/probe definitions, install and update scripts). Printers install a prebuilt deployment branch through Moonraker. |
| Klipper | `CPBPILOT/klipper` (fork of `Rat-OS/klipper`) | The firmware RatOS pins. Stock RatOS: mainline from 2024-12-06 plus 6 RatOS patches. **This edition: Kalico plus the same RatOS patches.** |

- `Rat-OS/RatOS-configuration` is retired (merged into the configurator). The `CPBPILOT/RatOS-configuration` fork isn't needed.
- RatOS enforces its pinned firmware with `klipper-fork-migration.sh` and the `pinned_commit` in `moonraker.conf`. After every firmware update, a post-merge hook reflashes connected MCUs (`ratos flash`) and re-links RatOS's Python extensions.

INDX on Kalico:

| Piece | Where it lives |
|---|---|
| Host support (`[indx]`, `sensor_type: indx`, induction heater, `INDX_DOCK_MEASURE`) | Built into Kalico (`klippy/extras/indx/`, since 2026-07-13). `indx_klipper` is **not** needed. |
| Smart Head firmware (SAME51, USB) | Built from the Kalico tree with `board_configs/bondtech_indx_usb.config`. Flashed through the USB bootloader `04d8:e483` (CAN RESET jumper). |
| Load-cell probe (ADS131M02) with tap "pullback" analysis | Kalico `klippy/extras/load_cell/` |
| Eddy scanner (`register_as_probe`, `amplitude_errors`, `PROBE=scanner`, rapid scan) | Kalico, since 2026-10-08. Mainline Klipper can't run it alongside the load cell yet. |
| Macros | `BondtechAB/INDX` → `CPBPILOT/INDX`, `macros/` |

## 3. Risks

### Risk 1: RatOS on Kalico (replaces "RatOS's Klipper is too old")

Kalico is closer to what RatOS expects than current mainline Klipper is:

| API RatOS uses | Mainline (2026-11) | Kalico (2026-11) |
|---|---|---|
| `kinematics.note_z_not_homed()` (`ratos_homing.py`) | removed | present |
| Old probe API: `multi_probe_begin`, `probe_prepare` (`z_offset_probe.py`, VAOC) | removed | present |
| Probe results as plain lists | now `ProbeResult` | unchanged |
| `toolhead.register_step_generator()` (hybrid kinematics) | removed | removed |
| Old-style imports (`import pins`) | work | work, through Kalico's compat import hook |

Differences still to verify:

- **Hybrid kinematics** (`ratos_hybrid_corexy.py`) needs porting before hybrid printers can use this edition. Not needed for the first target (stock CoreXY).
- **Newer Python packages:** Jinja2 2.11 → 3.1.6 (all RatOS macros) and matplotlib 3.9 need testing with RatOS's macros and extensions. numpy ends up at 1.26.4, not Kalico's 2.0.2, because RatOS's `pygam==0.9.1` requires numpy < 2; `pip check` is clean. On **32-bit Pis**, every Kalico requirement has a piwheels wheel except **pillow 11.3.0**, so the migration installs with a constraint of `pillow==11.2.1` (the newest 32-bit wheel) to avoid a slow, fragile source build.
- **Test results (2026-12-02, Python 3.9 / Bullseye container):** Kalico's full suite on the patched branch has 321 passed and 12 failed. The 12 failures are identical to unpatched Kalico's (they need dictionaries for boards not built locally). The RatOS Octopus F446 `firmware.config` builds from Kalico with Bullseye's GCC 8.3.
- **`gcode_shell_command`** is built into Kalico. RatOS's own copy is skipped automatically (RatOS doesn't overwrite existing files), so RatOS macros must work with Kalico's version.
- **Beacon modules** (`beacon_mesh.py` and others): only needed for Beacon users, but required before the edition can be shared.
- **RatOS's 6 Klipper patches:** ✅ ported to Kalico (see §5, Phase 1).

### Risk 2: INDX head firmware needs a newer compiler than RatOS ships

Kalico compiles the INDX C++ sources with `-std=c++20`, which needs GCC ≥ 10. RatOS images are Raspberry Pi OS **Bullseye**, whose `gcc-arm-none-eabi` is **GCC 8.3**. RatOS normally compiles board firmware *on the printer*, so the INDX head likely can't be built on a stock RatOS image. (Other boards such as the Octopus are plain C and are unaffected.)

Options:

- **Prebuilt firmware (chosen):** CI builds the INDX `klipper.bin` for the pinned Kalico commit with Kalico's own CI toolchain (Ubuntu 24.04, GCC 13.2), and the wizard flashes that. It's always in step with the host, and nothing needs compiling on the Pi.
- Modern Arm GNU toolchain on the printer: 64-bit images only, so it **doesn't apply to the first target (32-bit image)**.
- Later: a Bookworm-based image (GCC 12).

Status: **confirmed 2026-12-02.** Bullseye's GCC 8.3 fails (`unrecognized command line option '-std=c++20'`). GCC 13.2 builds the INDX firmware (53,404 bytes, `same51j19a`) from `indx/v2.1.x`; see `scripts/indx-dev/build-indx-firmware.sh`. Note the build also needs `libstdc++-arm-none-eabi-newlib`. GCC 8 accepts `-std=c++2a`, but we won't ship heater firmware from a compiler Bondtech and Kalico don't test.

### Risk 2b: Debian Bullseye is end-of-life

Debian 11 left long-term support in August 2026, and its security mirror is being emptied (packages already return 404). RatOS images are Bullseye-based, so any RatOS script that runs `apt install` can start failing, both on printers and during image builds. Mitigation: avoid new apt dependencies, point image builds at `archive.debian.org` where needed, and track RatOS upstream's plans for a Bookworm base.

### Risk 3: INDX macros collide with RatOS macros

- **Same names:** `M104`, `M109`, `LOAD_FILAMENT`, and **`T0`**. The configurator *generates* `[gcode_macro T0]` into `RatOS.cfg` (per-tool filament metadata, calling `_SELECT_TOOL`), while INDX defines `T0`…`T3`. For INDX, the configurator must generate `T0`…`Tn` that keep RatOS's per-tool variables but call INDX's `CHANGE_TOOL`.
- **Saved variables:** no name clashes. INDX's variables (`active_tool`, `t{n}_offset_x/y/z`, `toolchange_count`, `tc_mode`, …) and RatOS's (`idex_*`, `t{n}_filament`, `nozzle_expansion_*`) can share `ratos-variables.cfg`.
- **`G28`:** INDX uses `[homing_override]`, while RatOS uses `ratos_homing.py` with its `HOME_X/Y/Z` macros. → Port the INDX order (home Y, home X at `clearance_y`, fetch T0, home Z on T0) into RatOS's homing. Don't include INDX's `homing.cfg`.
- **`[save_variables]`:** only one is allowed and RatOS already generates it. → INDX shares RatOS's file. Check variable names for clashes.
- **`START_PRINT`:** pick up the tool before any heating, and mesh with cold nozzles (scanner). RatOS's existing `INITIAL_TOOL` parameter and its RMMU logical→physical tool mapping in M104/M109 are the hook points.
- **`v-core-3.cfg`** assumes a conventional toolhead (fans on mainboard pins).
- **Input shaper:** RatOS board definitions assume ADXL345 (SPI); the INDX head has a LIS2DW (I2C).

Approach: vendor the INDX macros into `configuration/toolchangers/indx/` with a `VENDORED_FROM` commit marker, and adapt them there. Keep upstreamable hooks on `CPBPILOT/INDX@ratos` for a pull request to Bondtech.

### Risk 4: Configurator data model

A RatOS toolhead is hotend + extruder + probe + optional toolboard. INDX is one physical toolhead (the Smart Head) carrying N passive tools that are not Klipper extruders. This needs new hardware definitions, a "toolhead type" switch, an INDX tools step and config generation.

### Risk 5: Mechanical integration varies per machine

There are no published V-Core INDX parts, and the FFG adapter, dock mounting, Y travel to the docks (default dock Y = −26 → `position_min`) and endstops vary from machine to machine. The wizard asks for these values; nothing is hard-coded.

## 4. Repositories, branches, versions

| Repo | Fork | Branch | Based on | Purpose |
|---|---|---|---|---|
| RatOS-configurator | `CPBPILOT/RatOS-configurator` | `indx/v2.1.x` (source) → CI publishes `indx/v2.1.x-deployment` | `source/v2.1.3` (`9a820c03`) | Wizard, configuration, scripts |
| klipper | `CPBPILOT/klipper` | `indx/v2.1.x` | Kalico `main` @ `122c70c8c` (2026-11-23) + RatOS patches | Firmware pinned by RatOS |
| INDX | `CPBPILOT/INDX` | `ratos` | `main` | Upstreamable macro hooks |
| RatOS (image) | `CPBPILOT/RatOS` | `indx/v2.1.x` | `V2.1.x` | SD image pointing at the forks |

Feature work goes on `indx/feat/<topic>` branches and is merged by pull request.

**Versioning (decided 2026-12-02):** `<upstream version>.<INDX build>`, named **"RatOS 2.1.3.1 INDX Edition"**.

- First release: **`2.1.3.1`**, with pre-releases `2.1.3.1-alpha.1`, `-beta.1`, `-rc.1`. Fixes ship as `2.1.3.2`, …; after rebasing onto upstream 2.1.4 the next release is `2.1.4.1`.
- Tags: `source/v2.1.3.1` on the source branch and `v2.1.3.1` on the deployment branch (the one printers track).
- Image `src/version`: `2.1.3.1`; image files are named `…-RatOS-INDX-2.1.3.1-raspberry-rpi32.img.xz`. `DIST_NAME` stays `RatOS`, because RatOS's scripts depend on it.
- Why four numbers: Moonraker's update manager parses tags with any number of numeric parts plus `alpha|beta|rc` suffixes, so Mainsail shows these versions correctly and orders them. A word suffix like `-indx.1` is *not* parsed, and Mainsail would show only a commit hash. The configurator doesn't parse RatOS's own version (its post-processor version is a constant), and the upstream `package.json` version stays untouched (npm needs a three-part version there).
- Branches stay `indx/v2.1.x`, which matches the 2.1.x base.

**Kalico updates ("stay current"):** printers never auto-track Kalico `main`. Every few weeks we rebase `indx/v2.1.x` onto a newer Kalico commit, run the offline tests, then bump `pinned_commit` and release. That way you get new Kalico features without untested firmware landing on the printer.

## 5. Phases

Sizes are relative (S, M, L).

### Phase 0: Groundwork (S) ✅

- Forks created; branches `indx/v2.1.x` created; this plan committed.
- Read-only snapshot of the printer's config taken through Moonraker (`~/Projects/printer-snapshot-3-dp0/`, kept outside git).
- Backups: not needed. The INDX edition goes on a **new SD card** and the current card stays untouched.

### Phase 1: RatOS on Kalico (L, go/no-go) ✅

1. ✅ `CPBPILOT/klipper@indx/v2.1.x`: Kalico `main` with RatOS's 6 patches ported in 4 commits (`log_points`, reactor yields for large meshes, slow-template warnings, `split_delta_z` minimum 0.001), plus a test-double fix.
2. ✅ Dev containers: `scripts/indx-dev/` (Bullseye/Python 3.9 test image, and a Kalico-CI firmware builder).
3. ✅ Kalico's own test suite on the patched branch: no regressions against unpatched Kalico (see Risk 1).
4. ✅ **Batch smoke tests** (`scripts/indx-dev/smoke-test.sh`, V-Core 3 500 / Octopus fixture) on Kalico:
   - `G28`, Z tilt, a 900-point bed mesh with profile save/load, and a full `START_PRINT` → print → `END_PRINT` cycle all pass.
   - This needed three RatOS fixes: `set_position` homing-axes format (`ratos_homing.py`) and the `motor_off` event signature (`named_offsets.py`, hybrid kinematics).
   - Not covered yet: Beacon modules, nozzle priming (probe values are meaningless in batch mode), input shaper/resonance tools, IDEX/VAOC, hybrid kinematics.
5. ✅ **Pointing RatOS at the forks:**
   - `moonraker.conf` tracks `CPBPILOT/RatOS-configurator@indx/v2.1.x-deployment` and pins Klipper to `CPBPILOT/klipper@indx/v2.1.x` (`9248f2a5`).
   - `klipper-fork-migration.sh` targets that fork and branch. It also migrates *from* RatOS's own fork and stock Kalico, and removes symlinked extensions before the checkout, because Kalico tracks files at paths where RatOS puts symlinks (eg `gcode_shell_command.py`).
   - New `ensure_klipper_pip_requirements` step in `ratos-update.sh` installs Kalico's Python requirements, with overrides: `numpy==1.26.4` everywhere (RatOS's `pygam` needs numpy < 2, which otherwise causes reinstall churn on every update) and `pillow==11.2.1` on 32-bit Pis.
   - Tested in the container for 64-bit and 32-bit: no churn, `pip check` clean.

- **Gate:** if RatOS can't be made to run on Kalico, fall back to mainline Klipper (scanner deferred). Currently passing.

### Phase 2: Build pipeline and alpha image (M) ✅

Done 2026-12-03: configurator CI publishes `indx/v2.1.x-deployment`, and the first image (2.1.3.1-alpha.1, rpi32) builds. Image fixes needed on Ubuntu 24.04 runners: register qemu-arm with the `C` (credentials) flag so `sudo` works in the chroot; install pnpm 9 (newer pnpm has no 32-bit ARM build); build Crowsnest's camera-streamer from the `mryel00` fork (its `legacy/bullseye` branch is gone from `ayufan`).

- **Configurator CI** on `CPBPILOT/RatOS-configurator`:
  - build `indx/v2.1.x` into `indx/v2.1.x-deployment`, the prebuilt branch printers install and update from;
  - run the smoke tests;
  - build the INDX head firmware with Kalico's CI toolchain.
- **Image recipe** (`CPBPILOT/RatOS@indx/v2.1.x`):
  - point the configurator at our deployment branch and Klipper at `CPBPILOT/klipper@indx/v2.1.x` (Kalico);
  - fix the setup script path (the recipe runs `scripts/setup.sh`, but deployment branches only have `app/scripts/setup.sh`; upstream's own `v2.1.0` tag has the same problem);
  - pin `pillow==11.2.1` for the 32-bit build;
  - set the version to `2.1.3.1-alpha.1`;
  - update CI (retired `upload-artifact`/`cache` versions, branch triggers);
  - build `raspberry/rpi32` on GitHub Actions.
- **The printer is being rebuilt** (gantry disassembled for the FFG + INDX work as of 2026-12-02), so there's no test stage on the old toolhead. The alpha's first boot will be on the rebuilt machine, so it should already include the INDX essentials from Phases 3–4 (head flashing and a working INDX config, even if set up by hand). The full wizard steps and the calibration page follow as updates.
- **You:** once the printer is back together, flash the alpha image onto the new SD card, boot it, and run the wizard to generate a fresh config.
- The RatOS Beacon modules on Kalico move to Phase 9 (only needed for sharing).

### Phase 3: INDX head flashing (M) — implemented 2026-12-03, hardware test pending

Implemented as designed below: `configuration/boards/bondtech-indx/` (see its README), the `smartHead` board property (`SmartHeadPinMap`: only the extruder motor pins are required), the `BONDTECH-INDX-TMC2240` driver, the wizard's DFU detection using the board's own `dfu.flashDevice`, and the `indx-firmware` job in `indx-publish.yml` (`scripts/indx-dev/ci-build-indx-firmware.sh`). The head's firmware version matches the host's because both build from the same fork and commit.

How RatOS flashes boards today: every path (wizard, `ratos flash`, the reflash after Klipper updates) calls `compileFirmware()`. That copies the board's `firmware.config`, stamps RatOS's naming serial `<board id>-<toolhead suffix>` into it, and runs `make` on the printer. It then flashes with `flash-path.sh` (toolboards running Klipper), the board's own script, or `dfu-flash.sh` (STM32 DFU only). None of this works for INDX, because its firmware needs C++20 (Risk 2) and its bootloader isn't STM32 DFU. The design:

- **Prebuilt firmware in CI:** `indx-publish.yml` builds the head firmware from the pinned Kalico commit with Kalico's CI toolchain (Ubuntu 24.04, GCC 13 plus `libstdc++-arm-none-eabi-newlib`). It uses `board_configs/bondtech_indx_usb.config` with one change: the USB serial is RatOS's `bondtech-indx-t0` instead of the chip ID. The binary goes into the *deployment* at `configuration/boards/bondtech-indx/firmware/`, together with the Kalico commit it was built from. Host and firmware always match, because both come from the same deployment.
- **Configurator:** a new `prebuiltFirmware` flag in the board schema. `compileFirmware()` copies the prebuilt binary instead of compiling, and every flash path uses the board's own `flash.sh` instead of `flash-path.sh`/`dfu-flash.sh`.
- **`flash.sh`:** calls Kalico's own `scripts/flash_usb.py -t indx -s 0x4000` with the prebuilt binary, so Bondtech's exact procedure applies (CRC patch, then `dfu-util -d ,04d8:e483`).
  - Pointed at `/dev/RatOS/bondtech-indx-t0`, it first sends the 1200-baud bootloader request, so reflashing after updates needs **no jumper**.
  - Pointed at `04d8:e483`, it flashes a head already in its bootloader (CAN RESET jumper), which covers the first flash.
- **udev:** RatOS's generic rule only names devices whose USB manufacturer is "Klipper"; the INDX reports "Bondtech". `98-bondtech-indx.rules` matches manufacturer "Bondtech" and product "INDX" and creates `/dev/RatOS/bondtech-indx-t0`. The bootloader reports "INDX Toolboard Bootloader", so the name exists only while firmware is running.
- **Board definition** `configuration/boards/bondtech-indx/`:
  - `board-definition.json`: toolboard, DFU `04d8:e483`, jumper instructions and photos from the INDX repo (GPLv3, attributed);
  - `firmware.config`;
  - `compile.sh` (checks the prebuilt binary) and `flash.sh`;
  - the udev rule;
  - `toolboard-config.cfg`.
  - The integrated driver needs a new driver entry: TMC2240, SPI, `rref: 24000`, 0.6 A.
- **Test:** flash the bench head from the wizard (first flash with the jumper), confirm `/dev/RatOS/bondtech-indx-t0` and the MCU connection, then reflash without the jumper.

### Phase 4: INDX Klipper config, RatOS-style (L) — implemented 2026-12-03, hardware test pending

Implemented per the design below (see `configuration/indx/README.md`). Verified in Kalico batch mode against the real Octopus and INDX dictionaries (`scripts/indx-dev/indx-batch-test.sh`): the generated config loads, G28 runs Bondtech's homing through `[ratos_homing]`, and a print runs START_PRINT, T0 → T1 → T0 and END_PRINT. Also added: an I2C variant for LIS2DW boards, TMC2240 `rref`, extruder direction and PID handling for smart heads, the scanner mesh limits, and cold levelling (`preheat_extruder: False`). Not yet possible without hardware: Z tilt and meshing (batch mode can't simulate the load cell's force curve). Bring-up order on the printer: flash, CALIBRATE_LOAD_CELL, INDX_CALIBRATE, dock measurement, then the scanner.

- Vendor and adapt the macros (Risk 3): homing, M104/M109, LOAD_FILAMENT, save_variables, START_PRINT/END_PRINT/PAUSE/RESUME, `T0`…`Tn` generated from the tool count.
- The printer.cfg templates (eg `templates/printers/v-core-3.ts`) write default `control: pid` values into `[extruder]`. INDX's induction heater must use `control: watermark`, so the templates need to branch on the hotend type.
- Hardware definitions:
  - `hotends/bondtech-indx.cfg`: `sensor_type: indx`, watermark control, `smooth_time: 0.3`, max 300 °C;
  - `extruders/bondtech-indx-dx.cfg`: `rotation_distance: 5.7`, TMC2240 at 0.6 A;
  - `z-probe/indx-load-cell.cfg`: Kalico `[load_cell_probe]` with pullback;
  - `[probe_eddy_current scanner]` with mesh defaults (mesh cold, `PROBE=scanner METHOD=rapid_scan`, `zero_reference_position` at the Z-home point);
  - LIS2DW input shaper, `[angle indx]`, LEDs, part fan.
- Geometry: docks front or rear, Y travel to the docks, endstops, mesh bounds, all from wizard input.
- **Test:** the wiki's bring-up checks, then the docks and a first tool change from the console.

**Design (2026-12-03), from reading Bondtech's macros and RatOS's generator:**

- **Macro collisions are few.** Of Bondtech's 99 macros, only `M104`, `M109` and `LOAD_FILAMENT` exist in RatOS.
  - `M104`/`M109`: Bondtech's versions use `rename_existing`. Loaded after RatOS's, they chain: Bondtech's per-tool rules, then RatOS's offsets and Beacon handling, then Klipper. No edits needed.
  - `LOAD_FILAMENT`: Bondtech's (`TOOL=`, `TYPE=`) replaces RatOS's. RatOS's is mainly called by filament-sensor auto-load, which INDX heads don't have. Known limitation.
- **Homing.** RatOS's `[ratos_homing]` is a `homing_override` (plain `G28 X/Y/Z` inside it homes for real). Bondtech's `[homing_override]` body becomes the `gcode:` of `[ratos_homing]` in `configuration/indx/homing.cfg`, included after `RatOS/homing.cfg`. No second override.
- **State.** RatOS already generates `[save_variables]`. INDX shares it (Bondtech only needs one to exist).
- **MCU name.** Bondtech's macros never name the MCU (they use `printer.indx`), so RatOS's `toolboard_t0` works: `[indx] mcu: toolboard_t0`.
- **Files.** `configuration/indx/`: Bondtech's `indx-tc-macros.cfg` and `indx-cal.cfg` vendored unchanged (GPLv3, attributed, with a sync note); `homing.cfg` (adapted as above); `hardware.cfg` (`[indx]`, `[angle indx]`, `[neopixel indx]`, `[lis2dw]` over I2C, `[probe_eddy_current scanner]`).
- **Generator** (`config-generation/toolhead.ts`), when `toolboard.smartHead == 'bondtech-indx'`:
  - render the hotend file as written: no heater-pin, thermistor or pull-up rewrites, no PID block;
  - skip the hotend fan (owned by `[indx]`) and the ADXL345;
  - add the INDX includes, plus `TOOL_POSITIONS` and `T0`…`Tn` from the wizard's tool count, dock side and placeholder dock positions (`docks_calibrated: False` until measured, as Bondtech intends).
- **Hardware files** selectable in the wizard: `hotends/bondtech-indx.cfg`, `extruders/bondtech-indx-dx.cfg`, `z-probe/bondtech-indx-load-cell.cfg`.
- **START_PRINT:** first pass relies on RatOS's existing flow plus INDX's homing and `T<n>` macros. Mesh with the scanner (`PROBE=scanner METHOD=rapid_scan`) through RatOS's bed-mesh hook. Revisit after the first print.

### Phase 5: Wizard UI (L) — first part implemented 2026-12-03, walked through on the printer 2026-12-04

Done: picking the Bondtech INDX as the toolboard selects the smart head's hardware (`src/data/indx.ts`: hotend, `indx` sensor, DX extruder with 32 microsteps, load cell probe, INDX PCB fan port, on-board LIS2DW, default INDX settings). The toolhead step greys out the built-in parts, hides the hotend fan, and adds an "INDX tools & docks" section: tool count, dock side, scanner, part cooling (radial / CPAP, which also picks the fan header). Validation: INDX-only parts need the INDX toolboard. Still to do from the list below: `clearance_y`, non-printing tools, seat-check thresholds, and the printable-area calculation. The toolboard flash flow is covered by Phase 3's board definition.

*Status 2026-12-04, first run on the alpha.2 Pi (V-Core 3 500, Octopus, INDX head not fitted yet).* The wizard runs end to end with the INDX picked on the toolboard step and **Skip** used past the INDX flash. Fixed along the way: Kalico-style imports in `check-version.py` (Octopus version check); INDX checks moved from the toolhead schema to generation time (they trapped the wizard); a warning when a board's firmware version can't be read; the toolhead falls back to the printer's default when none is saved (a lost toolhead made Hardware Selection impossible); non-awaiting async selectors made synchronous (picking the INDX redrew the page); the INDX endstop connector (PA9, with pull-up) usable as the X endstop; SPI drivers on a toolboard no longer take the control board motor slot's pins (the INDX TMC2240 had Octopus MOTOR2 pins). The generated config was reviewed against the user's saved wizard state. **The config has not been written to the printer yet** (the user confirms the setup after updating to deployment `0571f955` or later).

Found on that run, still open:
- **Y travel to front docks:** `[stepper_y] position_min` stays 0 while the dock placeholders are at Y −26. Needs the measured value (bring-up), then the wizard should ask for it with `clearance_y`.
- ~~**Extruder microsteps:** a saved extruder rail keeps 64.~~ Fixed 2026-12-04: the generator always renders Bondtech's 32 microsteps for an INDX extruder, whatever the saved rail says (found again on the printer's first generated config).
- **Start-print prime location:** RatOS's prime blob defaults to X max, Y min, the front edge, which is next to front docks. Check it clears the docks, or move it (`variable_nozzle_prime_start_x/y` in printer.cfg).
- The image now builds the Pi host MCU firmware as `pi` so it carries a version (image commit `9b7c3d93`, built, not yet booted).


- **Hardware Selection:** "Toolhead type: Conventional / Bondtech INDX". INDX locks the hotend, extruder, probe and toolboard.
- **Toolboard Preparation:** an INDX flash flow (bootloader detection, jumper instructions, flash, detect `usb-Bondtech_INDX_*`).
- **New "INDX tools & docks" step:** tool count (1–N), dock side (front/rear → `dock_dir`), `clearance_y`, non-printing tools, scanner yes/no, advanced seat-check thresholds.
- **Part cooling:** "Dual 40×10 radial blowers" or "CPAP" (`indx.partCooling`). Radial auto-selects the INDX PCB fan port (`2pin-toolboard`, PA1, tachometer PA0). CPAP offers only control-board fan headers. *Backend done 2026-12-03:* schema, validation (radial must be on the INDX PCB, CPAP must be on the control board), the tachometer for radial, and a printer.cfg `[fan]` override for CPAP that steers to `min_power` (never `off_below`) and lists Bondtech's `INDX_FAN_CALIBRATE` steps. Phase 6's calibration page must run `INDX_FAN_CALIBRATE` for either type.
- **Printable area:** compute the area every tool can reach, from the dock clearance (Bondtech says it costs up to 28.5 mm of Y) and the calibrated per-tool XY offsets. Generate the axis limits and mesh bounds from it, and show the bed size to enter in the slicer. Recompute after offset calibration (Phase 6).
- Zod schemas, config generation, tests.

### Phase 5b: Optional tool-change purge and wipe (M) — implemented 2026-12-04, hardware pending

*Implemented 2026-12-04* (`configuration/indx/purge.cfg`, see its header):
- **Two switches** in `TOOL_POSITIONS`: `purge_enabled` (purge into the silicone block) and `wipe_enabled` (wipe through the brush). Wipe only is for prints with a slicer prime tower: the tool heats over the brush, the ooze from docking and heating is wiped off, and the purge happens in the tower. Both: no prime tower needed. The tool heats at the first spot it goes to (the purge point, or the brush START when only wiping), and only the positions of what is switched on are needed.
- `_CHANGE_TOOL_APPLY` has one marked RatOS block: with either switch on and an incoming tool that heats (target > 0, not in `no_heat_tools`), the pickup runs `_INDX_PICKUP_PURGE` instead of `_PICKUP_TOOL`. Cold pickups (homing's T0 fetch, calibration) are unchanged.
- `_INDX_PICKUP_PURGE` runs Bondtech's pickup steps, but the grab and its retry get no `RESTORE_Z`, so Z stays hopped. If the seat check fails, Z drops at the clearance line before `_PICKUP_SEAT_FAIL` pauses, so the paused position (and RESUME) is at print height as before. `_PICKUP_FINISH` gets `TARGET=0`; heating moves to the bucket.
- Purge route: along `clearance_y` (a carriage position, corrected for the tool's Y offset) to the purge X, straight in Y to the purge point, `M109` there, purge `purge_length` at `purge_feedrate`, dwell, `wipe_passes` strokes between brush START and END, straight out in Y to `clearance_y`, then to the XY where the change began (clamped to the axis limits with the new offsets), and only there Z down. `SAVE/RESTORE_GCODE_STATE` keeps the slicer's E position and extrusion mode.
- If the purge can't run (positions not saved or out of reach, target below `min_extrude_temp`), it prints why and does what the plain pickup does: Z down where it is, then `M109`. A print never stops because of the purge settings.
- Positions: `INDX_SET_PURGE_POSITION`, `INDX_SET_BRUSH_POSITION POINT=START|END` (Klipper only takes `KEY=VALUE` arguments, so a bare `START` is rejected), saved as `purge_pos_x/y`, `brush_start_x/y`, `brush_end_x/y` in G-code coordinates of the tool on the head, so every tool's nozzle reaches the same spot. They warn if a point is on the dock side of `clearance_y` within 30 mm of a dock's X. `INDX_PURGE_WIPE [TEMP=] [PURGE=0|1] [WIPE=0|1]` tests it by hand (defaults to the switches, or both when both are off), `INDX_PURGE_STATUS` shows it.
- Settings in `TOOL_POSITIONS` (printer.cfg): `purge_enabled`, `wipe_enabled`, `purge_length` 10 mm, `purge_feedrate` 180 mm/min, `purge_dwell` 0.5 s, `wipe_passes` 3, `wipe_feedrate` 6000. Wizard: "Purge bucket" in the INDX section (None / Brush only: wipe, with a prime tower / Silicone block and brush: purge and wipe) sets the two switches; `purge.cfg` is always included, so a bucket fitted later needs only those variables.
- Not handled: printers whose gantry moves in Z (the purge never moves Z); START_PRINT still uses the prime blob (`INDX_PURGE_WIPE` could replace it later).
- Tests: generator tests (`indx-config.test.ts`) and two batch scenarios (`indx-batch-test.sh`). `purge`: a change before positions are saved, saving them, a purged and wiped change, and `INDX_PURGE_WIPE`. `wipe`: wipe only with just the brush saved. Each change ends at the starting XY and Z.

Original proposal:


Bondtech's development kit doesn't purge (each tool has its own nozzle; a small slicer wipe tower is recommended). Prusa's CORE One INDX integration does, and its sequence is the model (Prusa video "Quick INDX Update – Nozzle Purge & Waste Solution", transcript from the user):
1. pick up the tool;
2. move to the waste bucket, heat to printing temperature there, and wipe off any ooze from docking;
3. purge into the front of a V-shaped silicone block, so pressure builds up in the nozzle;
4. pass through the brush behind it, which knocks the purge off into the bucket;
5. print;
6. on park, the nozzle sits on a silicone pad in the dock, which holds pressure and stops passive leaking while it cools. A side fan speeds up the cooling of the docked tools.

For INDX Edition:
- **Macro:** an optional step in `_CHANGE_TOOL_APPLY` between `_PICKUP_TOOL` and the Z restore: move to the bucket, heat there (the pickup already starts heating), purge a set length at a set speed, then wipe across the brush and return. Also usable at print start in place of the prime blob.
- **Settings**, next to the dock positions in `TOOL_POSITIONS` (printer.cfg): enable/disable, bucket and brush XY, purge length and speed, wipe moves, Z height. Measured on the calibration page (Phase 6).
- **Wizard:** a "Purge bucket and brush fitted" yes/no in the INDX section. When yes, the slicer wipe tower can be turned off (Phase 7 docs).
- **Hardware (user):** a bucket, a silicone block and a brush mounted where the head reaches them without crossing the docks; silicone pads in the docks; optional dock cooling fan. None of this exists for the V-Core yet.
- **Decided 2026-12-04:** runs on **every tool change** (as Prusa's). Positions are **calibrated, not typed in**: jog the nozzle to the spot and run a save macro, like the camera position in `indx-cal.cfg` (`SAVE_VARIABLE cam_pos_x/y/z`). For example `INDX_SET_PURGE_POSITION` (purge point in the silicone block) and `INDX_SET_BRUSH_POSITION START|END` (wipe stroke), saved to `save_variables` so no `SAVE_CONFIG` or restart is needed; the calibration page (Phase 6) wraps them in a step.
- Design notes: on a V-Core 3 the bed moves in Z and the head doesn't, so a bucket mounted to the frame like the docks is at a fixed height for the nozzle, whatever the print height. The purge travel must keep the Z hop until the nozzle is clear of the print, and the macro must wait for temperature at the bucket before purging. `_PICKUP_TOOL` currently does the Z restore itself (`RESTORE_Z`), so the purge has to go before that drop.
- Open: where the bucket and brush go on the user's V-Core (somewhere reachable without crossing the front docks); the parts don't exist yet.

### Phase 6: Guided INDX calibration page (M–L)

A `/configure/indx` page modelled on RatOS's VAOC page, covering: bring-up checks → load cell calibration → dock Y, then dock X for each tool → tool-change test → Z offsets (`CAL_Z`) and XY offsets → scanner calibration (drive current, then the eddy calibration) → input shaper on the LIS2DW. Values are saved automatically. Plus a status panel.

### Phase 7: Slicer and docs (S)

OrcaSlicer/PrusaSlicer start and tool-change G-code (`START_PRINT INITIAL_TOOL=…`, `T{next_extruder}`), plus a docs page.

### Phase 8: Release (M)

- Release image from the same pipeline as the alpha, published as a **GitHub Release** on `CPBPILOT/RatOS` with checksums, plus install docs that mirror RatOS's (flash, first boot and hotspot, wizard). Tag the configurator to match.
- **Base OS decision for the release:** RatOS 2.1 images are Debian 11 (end-of-life Aug 2026, and Raspberry Pi 5 can't boot it). A Debian 12 / Raspberry Pi OS Bookworm base would add Pi 5 support and maintained packages, and its GCC 12 could build the INDX firmware on the printer. It's a bigger change to the image recipe and RatOS's scripts, so the alpha stays on Bullseye.
- **Switch script for other RatOS users:** points an existing install's `~/ratos-configurator` at our deployment branch and migrates Klipper to Kalico, without reflashing. It has to handle printers still on the old `v2.1.x-deployment` branch with plain mainline Klipper.
- Optionally, a 64-bit (`rpi64`) image. Upstream stopped publishing 64-bit Pi images after v2.0.1 because the CI build was too slow; for us it would give faster Python and PyPI wheels.

### Phase 9: Maintenance (ongoing)

- Periodic Kalico rebases (see §4). After each one, push Kalico's new release tags to `CPBPILOT/klipper` (`git fetch --tags kalico`, then `git push origin <new tags>`), so the host and the INDX firmware report Kalico versions (eg `v2026.12.00-5-g9248f2a5`) instead of an old mainline tag.
- Merge upstream RatOS releases.
- Offer the macro hooks and the V-Core integration to Bondtech.
- Port hybrid kinematics and the Beacon modules for wider sharing.

## 6. Testing and rollback

- **Offline, in the dev container (Bullseye/Python 3.9, same as the printer):**
  - Kalico test suite;
  - batch-mode runs of generated RatOS configs (Octopus + INDX dictionaries);
  - configurator unit tests;
  - ShellCheck.
- **On the printer, in stages (new SD card):**
  1. alpha image boots and the wizard generates a config;
  2. INDX on the bench;
  3. docks and tool changes;
  4. a multi-tool print.
- **Rollback:** put the original SD card back, then **reflash the Octopus** from it. The new card will have put Kalico firmware on the Octopus, and the old card's Klipper won't talk to it until it's reflashed (`ratos flash` over SSH, or the configurator's flashing page). RatOS only reflashes automatically after Klipper updates, not on boot. This swap-back is to be verified once, before relying on it.

## 7. Out of scope for now

- CAN mode (RRF only)
- IDEX + INDX
- printers other than the V-Core 3 (structure kept generic)

## 8. Open items

1. ~~Printer config, board MCU, Pi model and bitness~~: resolved 2026-12-02 (see §1).
2. ~~SD-card backup~~: replaced by the new-SD-card plan (§1).
3. ~~Is the INDX head already installed?~~ The printer is disassembled; the first test is on the rebuilt machine with INDX (§5, Phase 2).
4. When will the printer be back together, and is the INDX head and dock going on in this rebuild? This sets the deadline for the alpha image.
5. Dock geometry once the docks are mounted (measured later by the calibration page).
6. Before anything is changed on the printer over the network, ask first. Read-only access is fine.

## Appendix: local workspace (`~/Projects`)

| Folder | Remotes | Branch |
|---|---|---|
| `RatOS-configurator` | origin = CPBPILOT, upstream = Rat-OS | `indx/v2.1.x` |
| `klipper` | origin = CPBPILOT, kalico = KalicoCrew, mainline = Klipper3d, ratos = Rat-OS | `indx/v2.1.x` |
| `RatOS` | origin = CPBPILOT, upstream = Rat-OS | `indx/v2.1.x` |
| `INDX` | origin = CPBPILOT, upstream = BondtechAB | `main` |
| `indx_klipper` | BondtechAB | reference only (not needed with Kalico) |
