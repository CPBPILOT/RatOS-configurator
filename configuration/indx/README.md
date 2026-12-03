# Bondtech INDX tool changer (RatOS INDX Edition)

Klipper config for printers whose toolboard is the Bondtech INDX Smart Head. The configurator includes these files from `RatOS.cfg` after RatOS's own macros and homing, and writes `TOOL_POSITIONS` into `printer.cfg`. See `docs/indx/PLAN.md` (Phase 4) for the design.

| File | What it is |
| ---- | ---------- |
| `hardware.cfg` | `[indx]`, `[neopixel indx]`, `[angle indx]`: the Smart Head hardware RatOS's toolboard sections don't cover |
| `scanner.cfg` | The INDX Eddy Current Scanner, plus a `BED_MESH_CALIBRATE` wrapper that meshes with it by default |
| `indx-tc-macros.cfg` | Bondtech's tool-change macros, **unchanged** |
| `indx-cal.cfg` | Bondtech's calibration macros, **unchanged** |
| `homing.cfg` | Bondtech's homing, with one change: their `[homing_override]` gcode is the `[ratos_homing]` gcode, because RatOS already replaces G28 |
| `tool-positions.template` | Bondtech's `indx.cfg` up to its T0–T3 macros. The configurator fills it in for `printer.cfg`; Klipper doesn't include it |

The configurator also renders `T0`…`Tn` (routed to `CHANGE_TOOL`), the extruder, TMC2240 (`rref: 24000`), LIS2DW and part fan, and the scanner's `[bed_mesh]` limits.

Hardware values follow Bondtech's reference config, with one correction: the encoder (`[angle indx]`) is on `sercom5`, not the `sercom1` Bondtech's README shows. The encoder pins are on SERCOM5, and SERCOM1 is the load cell's bus.

## Source and updating

Vendored from [BondtechAB/INDX](https://github.com/BondtechAB/INDX) `macros/` at commit `566e4d1` (2026-11-19), GPLv3, © Bondtech AB. To update, copy `indx-tc-macros.cfg` and `indx-cal.cfg` over these. Then rebuild `homing.cfg` (Bondtech's header, `[ratos_homing]`, then their file from the line after `gcode:`) and `tool-positions.template` (their `indx.cfg` up to the T macros) the same way. Run `scripts/indx-dev/indx-batch-test.sh` afterwards.
