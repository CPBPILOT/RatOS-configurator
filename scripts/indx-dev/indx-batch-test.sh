#!/usr/bin/env bash
# INDX batch test: generate the V-Core 3 500 + Octopus + INDX config with the configurator
# (src/__tests__/fixtures/v-core-3-500-indx.json) and run it through Kalico in batch mode
# against the real Octopus and INDX firmware dictionaries.
#
#   startup  the generated config as is: every section must load
#   home     G28 X Y, MANUAL_TOOL_SEAT TOOL=0, G28 (stops at Z: the load cell isn't calibrated)
#   print    a "calibrated" copy: START_PRINT, T0 -> T1 -> T0 mid-print, END_PRINT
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

failed=0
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
	if grep -q -E 'Config error|Transition to shutdown' "$log"; then ok=0; echo -n "config error/shutdown  "; fi
	[ $ok -eq 1 ] && echo "PASS" || { echo "FAIL (log: $log)"; failed=1; }
	grep -F 'gcode response: !!' "$log" | sed 's/^gcode response: /         /' | sort | uniq -c | cut -c1-220
}
run startup "$FIX/indx" indx-startup.gcode "// Klipper state: Ready"
run home "$FIX/indx" indx-home.gcode "echo: HOMED_XY" "echo: Latch locked, T0 claimed."
run print "$FIX/indx-cal" indx-print.gcode "RatOS: Heating bed..." "echo: ON_T1" "echo: BACK_ON_T0" "RatOS: Done :)"
exit $failed
