# RatOS + Bondtech INDX: Implementation Plan

Version 0.2 · 2026-12-02 · Status: **Phase 1 in progress**

**TL;DR:** We're building a RatOS edition ("RatOS INDX") that runs Bondtech's INDX tool changer and sets it up through the RatOS web wizard. Following Bondtech's recommendation, it runs on **Kalico** (a Klipper fork with INDX support built in) instead of RatOS's own December 2024 Klipper. The main work is in the configurator fork (wizard plus RatOS's Klipper config). The SD-card image comes last; an existing RatOS printer can switch over through the normal update mechanism.

---

## 1. Goal and decisions

A RatOS edition that:

- runs a Bondtech INDX (Smart Head, Link Board, passive tools, Eddy Current Scanner);
- sets INDX up in the RatOS configurator wizard like any other RatOS toolhead: flash the head, choose hardware, configure tools and docks;
- guides INDX calibration in the browser;
- updates through Mainsail's update manager like stock RatOS;
- can be built as an SD-card image;
- is **configurable for other people's machines**: number of tools, docks at the front or rear, dock positions. Nothing is hard-coded to one printer.

Decisions (2026-12-02):

| Topic | Decision |
|---|---|
| First target machine | Rat Rig V-Core 3.0 500, stock CoreXY, MFBS FFG mod, **BTT Octopus V1.1 (STM32F446)**, physical X/Y endstops (X at 0, Y at 500/rear), ADXL345 on the Octopus |
| Host | **Raspberry Pi 4 (4 GB) on the 32-bit RatOS image** (Raspbian 11 Bullseye, Python 3.9.2) |
| Software on the printer today (2026-12-02) | configurator `v2.1.0-RC3-31` on the old `v2.1.x-deployment` branch (it never moved to upstream's `v2.1.x-deployment-2` line); Klipper mainline `b7233d119` (Dec 2024); Moonraker v0.9.3; beacon_klipper v2.0.0-34 |
| Toolhead | Bondtech INDX Smart Head with **6 tools, docks at the front**, plus the INDX Eddy Current Scanner. Replaces the current EVA2 + Rapido + Orbiter + Beacon H. |
| Firmware | **Kalico** (Bondtech's recommendation). RatOS's Klipper patches are carried on top. |
| Base RatOS version | upstream **v2.1.3** (the printer currently runs v2.1.1) |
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

**Versioning:** `<upstream version>-indx.<n>`

- First release: **`v2.1.3-indx.1`**. Tags are `source/v2.1.3-indx.1` on the source branch and `v2.1.3-indx.1` on the deployment branch.
- Image `src/version`: `2.1.3-indx.1`. `DIST_NAME` stays `RatOS`.
- Fixes ship as `-indx.2`…; after rebasing onto upstream 2.1.4 the next release is `v2.1.4-indx.1`.

**Kalico updates ("stay current"):** printers never auto-track Kalico `main`. Every few weeks we rebase `indx/v2.1.x` onto a newer Kalico commit, run the offline tests, then bump `pinned_commit` and release. That way you get new Kalico features without untested firmware landing on the printer.

## 5. Phases

Sizes are relative (S, M, L).

### Phase 0: Groundwork (S) ✅

- Forks created; branches `indx/v2.1.x` created; this plan committed.
- Read-only snapshot of the printer's config taken through Moonraker (`~/Projects/printer-snapshot-3-dp0/`, kept outside git).
- **Still to do (you):** image the printer's current SD card and back up `~/printer_data/config` before anything on the printer changes.

### Phase 1: RatOS on Kalico (L, go/no-go)

1. ✅ `CPBPILOT/klipper@indx/v2.1.x`: Kalico `main` with RatOS's 6 patches ported in 4 commits (`log_points`, reactor yields for large meshes, slow-template warnings, `split_delta_z` minimum 0.001), plus a test-double fix.
2. ✅ Dev containers: `scripts/indx-dev/` (Bullseye/Python 3.9 test image, and a Kalico-CI firmware builder).
3. ✅ Kalico's own test suite on the patched branch: no regressions against unpatched Kalico (see Risk 1).
4. Batch-mode test: the printer's real V-Core 3 500 / Octopus config plus RatOS extensions on Kalico, no hardware. Fix RatOS extensions and macros as needed (Jinja2 3, `gcode_shell_command`).
5. `klipper-fork-migration.sh` and `moonraker.conf`: point at `CPBPILOT/klipper@indx/v2.1.x` and the new pin, and reinstall Python requirements on migration (with `pillow==11.2.1` on 32-bit Pis). It must also handle printers coming from plain mainline Klipper on the old `v2.1.x-deployment` branch, like the first target.
6. On the printer: Kalico with the current toolhead, **only if** the Beacon modules pass offline. Otherwise go straight to INDX in Phase 3.

- **Gate:** if RatOS can't be made to run on Kalico, fall back to mainline Klipper (scanner deferred).

### Phase 2: INDX head flashing (M)

- Board definition `configuration/boards/bondtech-indx/`:
  - `board-definition.json`: toolboard, USB bootloader `04d8:e483`, jumper instructions with images from the INDX wiki;
  - `firmware.config` (= Kalico's `board_configs/bondtech_indx_usb.config`);
  - `compile.sh`/`flash.sh` (using the prebuilt firmware, per Risk 2);
  - a udev rule for a stable device name;
  - `toolboard-config.cfg`.
- Add the head to `ratos flash`, so it's reflashed after firmware updates.
- **Test:** Smart Head on the bench; flash from the wizard; MCU connects.

### Phase 3: INDX Klipper config, RatOS-style (L)

- Vendor and adapt the macros (Risk 3): homing, M104/M109, LOAD_FILAMENT, save_variables, START_PRINT/END_PRINT/PAUSE/RESUME, `T0`…`Tn` generated from the tool count.
- Hardware definitions:
  - `hotends/bondtech-indx.cfg`: `sensor_type: indx`, watermark control, `smooth_time: 0.3`, max 300 °C;
  - `extruders/bondtech-indx-dx.cfg`: `rotation_distance: 5.7`, TMC2240 at 0.6 A;
  - `z-probe/indx-load-cell.cfg`: Kalico `[load_cell_probe]` with pullback;
  - `[probe_eddy_current scanner]` with mesh defaults (mesh cold, `PROBE=scanner METHOD=rapid_scan`, `zero_reference_position` at the Z-home point);
  - LIS2DW input shaper, `[angle indx]`, LEDs, part fan.
- Geometry: docks front or rear, Y travel to the docks, endstops, mesh bounds, all from wizard input.
- **Test:** the wiki's bring-up checks, then the docks and a first tool change from the console.

### Phase 4: Wizard UI (L)

- **Hardware Selection:** "Toolhead type: Conventional / Bondtech INDX". INDX locks the hotend, extruder, probe and toolboard.
- **Toolboard Preparation:** an INDX flash flow (bootloader detection, jumper instructions, flash, detect `usb-Bondtech_INDX_*`).
- **New "INDX tools & docks" step:** tool count (1–N), dock side (front/rear → `dock_dir`), `clearance_y`, non-printing tools, scanner yes/no, advanced seat-check thresholds.
- Zod schemas, config generation, tests.

### Phase 5: Guided INDX calibration page (M–L)

A `/configure/indx` page modelled on RatOS's VAOC page, covering: bring-up checks → load cell calibration → dock Y, then dock X for each tool → tool-change test → Z offsets (`CAL_Z`) and XY offsets → scanner calibration (drive current, then the eddy calibration) → input shaper on the LIS2DW. Values are saved automatically. Plus a status panel.

### Phase 6: Slicer and docs (S)

OrcaSlicer/PrusaSlicer start and tool-change G-code (`START_PRINT INITIAL_TOOL=…`, `T{next_extruder}`), plus a docs page.

### Phase 7: Distribution (M)

- **Existing printer:** a one-time switch script points `~/ratos-configurator` at `CPBPILOT/RatOS-configurator@indx/v2.1.x-deployment` and runs the update. Updates then arrive through Mainsail.
- **SD image** (`CPBPILOT/RatOS@indx/v2.1.x`):
  - forks plus Kalico;
  - version `2.1.3-indx.1`;
  - fixed CI (`upload-artifact`/`cache` are on retired versions; the trigger only matches lowercase `v2.1.x`);
  - built on GitHub Actions.
- **Configurator CI:** build `indx/v2.1.x` into `indx/v2.1.x-deployment`, plus the INDX firmware binary.

### Phase 8: Maintenance (ongoing)

- Periodic Kalico rebases (see §4).
- Merge upstream RatOS releases.
- Offer the macro hooks and the V-Core integration to Bondtech.
- Port hybrid kinematics and the Beacon modules for wider sharing.

## 6. Testing and rollback

- **Offline, in the dev container (Bullseye/Python 3.9, same as the printer):**
  - Kalico test suite;
  - batch-mode runs of generated RatOS configs (Octopus + INDX dictionaries);
  - configurator unit tests;
  - ShellCheck.
- **On the printer, in stages:**
  1. firmware switch;
  2. INDX on the bench;
  3. docks and tool changes;
  4. a multi-tool print.
- **Rollback:**
  - SD image of the current system;
  - config backup;
  - pointing the configurator back at upstream (RatOS's migration script then restores its own Klipper and the MCUs get reflashed).

## 7. Out of scope for now

- CAN mode (RRF only)
- IDEX + INDX
- printers other than the V-Core 3 (structure kept generic)

## 8. Open items

1. ~~Printer config, board MCU, Pi model and bitness~~: resolved 2026-12-02 (see §1).
2. **Permission before touching the printer:** step 6 of Phase 1 (switching it to Kalico) is the first change on the printer. It needs the SD-card image backup first and an explicit go-ahead.
3. Dock geometry once the docks are mounted (measured later by the calibration page).

## Appendix: local workspace (`~/Projects`)

| Folder | Remotes | Branch |
|---|---|---|
| `RatOS-configurator` | origin = CPBPILOT, upstream = Rat-OS | `indx/v2.1.x` |
| `klipper` | origin = CPBPILOT, kalico = KalicoCrew, mainline = Klipper3d, ratos = Rat-OS | `indx/v2.1.x` |
| `RatOS` | origin = CPBPILOT, upstream = Rat-OS | `V2.1.x` |
| `INDX` | origin = CPBPILOT, upstream = BondtechAB | `main` |
| `indx_klipper` | BondtechAB | reference only (not needed with Kalico) |
