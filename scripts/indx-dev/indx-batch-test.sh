#!/usr/bin/env bash
# INDX batch test: generate the V-Core 3 500 + Octopus + INDX config with the configurator
# (src/__tests__/fixtures/v-core-3-500-indx.json) and run it through Kalico in batch mode
# against the real Octopus and INDX firmware dictionaries.
#
#   startup  the generated config as is: every section must load
#   home     G28 X Y, MANUAL_TOOL_SEAT TOOL=0, G28 (stops at Z: the load cell isn't calibrated)
#   print    a "calibrated" copy: START_PRINT, T0 -> T1 -> T0 mid-print, END_PRINT
#   purge    the calibrated copy with purge and wipe on: a change before the bucket positions
#            are saved (skipped), saving them, a change with purge and wipe, INDX_PURGE_WIPE
#   wipe     wipe only (prime tower setups): only the brush positions saved, a change, INDX_PURGE_WIPE
#
# The calibrated copy adds test-only values: load cell and INDX heater calibration (dummy
# numbers), docks_calibrated: True at the placeholder positions, and Y travel to the docks.
# Batch mode can't simulate the load cell's force curve, so probing beyond homing (Z tilt,
# meshing) reports TapValidationError; that is expected here.
#
# Usage (on the host): scripts/indx-dev/indx-batch-test.sh
# Requires: run.sh setup-venv, run.sh build-dicts and build-indx-firmware.sh (dictionaries)
set -uo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
WORK_DIR="$(cd -- "$SCRIPT_DIR/../../.." && pwd)"
FIX="$WORK_DIR/.indx-batch-fixtures"
LOG_DIR="$WORK_DIR/.indx-batch-logs"
DICT=(-d toolboard_t0=/work/klipper/dict/bondtech_indx.dict)
mkdir -p "$FIX" "$LOG_DIR"

echo "Generating the INDX config..."
rm -rf "$FIX/indx-generated"
INDX_DUMP_DIR=/work/.indx-batch-fixtures/indx-generated "$SCRIPT_DIR/ci-test.sh" __tests__/indx-config.test.ts > "$LOG_DIR/indx-generate.log" 2>&1 \
	|| { echo "config generation tests failed, see $LOG_DIR/indx-generate.log"; exit 1; }

rm -rf "$FIX/indx" "$FIX/indx-cal"
cp -a "$FIX/indx-generated" "$FIX/indx"
sed -i 's#/work/.ci-deps/config#/home/pi/printer_data/config#g' "$FIX/indx"/*.cfg
cp -a "$FIX/indx" "$FIX/indx-cal"
rm -rf "$FIX/indx-purge" "$FIX/indx-wipe"
sed -i -e 's/^variable_docks_calibrated: False/variable_docks_calibrated: True   # batch-test only/' \
	-e 's/^variable_nozzle_priming: .*/variable_nozzle_priming: False   # batch-test only/' "$FIX/indx-cal/printer.cfg"
cat >> "$FIX/indx-cal/printer.cfg" <<'CFG'

# BATCH TEST ONLY (scripts/indx-dev/indx-batch-test.sh)
[load_cell_probe]
counts_per_gram: 10
reference_tare_counts: 0

[indx]
coil_time_on: 5
coil_time_off: 5
coil_time_on_first: 4
max_power: 40
model_max_power_temp_coeff: 0.001
model_thermal_capacity: 2
model_to_ambient_r: 30

[extruder]
min_extrude_temp: 0

[stepper_y]
position_min: -30
CFG

cp -a "$FIX/indx-cal" "$FIX/indx-purge"
cp -a "$FIX/indx-cal" "$FIX/indx-wipe"
sed -i -e 's/^variable_purge_enabled: False/variable_purge_enabled: True   # batch-test only/' \
	-e 's/^variable_wipe_enabled: False/variable_wipe_enabled: True   # batch-test only/' "$FIX/indx-purge/printer.cfg"
sed -i 's/^variable_wipe_enabled: False/variable_wipe_enabled: True   # batch-test only/' "$FIX/indx-wipe/printer.cfg"
[ "$(grep -c -E '^variable_(purge|wipe)_enabled: True' "$FIX/indx-purge/printer.cfg")" = 2 ] &&
	[ "$(grep -c -E '^variable_(purge|wipe)_enabled: True' "$FIX/indx-wipe/printer.cfg")" = 1 ] ||
	{ echo "purge_enabled / wipe_enabled not found in printer.cfg"; exit 1; }

failed=0
MUST_NOT=()
run() { # <name> <fixture> <gcode> <must-contain...>
	local name="$1" fixture="$2" gcode="$3" log
	shift 3
	log="$LOG_DIR/klippy-indx-$name.log"
	printf '%-8s ' "$name"
	"$SCRIPT_DIR/batch-ratos.sh" "$fixture" "$SCRIPT_DIR/fixtures/$gcode" "${DICT[@]}" > /dev/null 2>&1
	cp "$WORK_DIR/.indx-batch/klippy.log" "$log"
	local ok=1 want
	for want in "$@"; do
		grep -q -F "gcode response: $want" "$log" || { ok=0; echo -n "missing '$want'  "; }
	done
	for want in ${MUST_NOT:+"${MUST_NOT[@]}"}; do
		grep -q -F "gcode response: $want" "$log" && { ok=0; echo -n "unexpected '$want'  "; }
	done
	if grep -q -E 'Config error|Transition to shutdown' "$log"; then ok=0; echo -n "config error/shutdown  "; fi
	[ $ok -eq 1 ] && echo "PASS" || { echo "FAIL (log: $log)"; failed=1; }
	grep -F 'gcode response: !!' "$log" | sed 's/^gcode response: /         /' | sort | uniq -c | cut -c1-220
}
run startup "$FIX/indx" indx-startup.gcode "// Klipper state: Ready"
run home "$FIX/indx" indx-home.gcode "echo: HOMED_XY" "echo: Latch locked, T0 claimed."
run print "$FIX/indx-cal" indx-print.gcode "RatOS: Heating bed..." "echo: ON_T1" "echo: BACK_ON_T0" "RatOS: Done :)"
# The change before the positions are saved falls back to the plain pickup (Z back at 0.3 where
# the pickup ended). After that every change and INDX_PURGE_WIPE ends back where it began.
MUST_NOT=("!! Move out of range")
run purge "$FIX/indx-purge" indx-purge.gcode "echo: CHANGE_TO_T1_UNCALIBRATED" \
	"!! INDX purge and wipe skipped: purge_pos_x is not saved" \
	"echo: Saved purge point: X=495.000 Y=-20.000 (T1)." "echo: Saved brush start: X=497.000 Y=-8.000 (T1)." \
	"echo: Saved brush end: X=490.000 Y=-8.000 (T1)." "echo: Purge on tool change: on" "echo: Wipe on tool change: on" \
	"echo: ON_T0_PURGED" "X:250.000 Y:290.000 Z:0.300" "echo: MANUAL_PURGE_DONE" "RatOS: Done :)"
# Wipe only needs no purge point, and never purges
MUST_NOT=("!! Move out of range" "!! INDX wipe skipped")
run wipe "$FIX/indx-wipe" indx-wipe.gcode "echo: Purge on tool change: off (purge_enabled in TOOL_POSITIONS)" \
	"echo: Wipe on tool change: on" "echo: Purge point: not saved" "echo: ON_T1_WIPED" \
	"X:290.000 Y:210.000 Z:0.300" "echo: MANUAL_WIPE_DONE" "RatOS: Done :)"
MUST_NOT=()
exit $failed
