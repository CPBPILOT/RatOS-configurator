#!/usr/bin/env bash
# RatOS-on-Kalico smoke test: runs RatOS's homing, levelling, meshing and a
# full START_PRINT/END_PRINT cycle in Kalico batch mode (no hardware).
#
# Usage (on the host): scripts/indx-dev/smoke-test.sh [fixture-dir]
# Default fixture: fixtures/v-core-3-500-octopus
# Requires: scripts/indx-dev/run.sh setup-venv && scripts/indx-dev/run.sh build-dicts
set -uo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
FIXTURE="${1:-$SCRIPT_DIR/fixtures/v-core-3-500-octopus}"
WORK_DIR="$(cd -- "$SCRIPT_DIR/../../.." && pwd)"
RUN_LOG="$WORK_DIR/.indx-batch/klippy.log"   # batch-ratos.sh recreates .indx-batch each run
LOG_DIR="$WORK_DIR/.indx-batch-logs"
mkdir -p "$LOG_DIR"
failed=0

for test in g28 level-mesh print; do
	printf '%-12s ' "$test"
	"$SCRIPT_DIR/batch-ratos.sh" "$FIXTURE" "$SCRIPT_DIR/fixtures/$test.gcode" >/dev/null 2>&1
	rc=$?
	cp "$RUN_LOG" "$LOG_DIR/klippy-$test.log" 2>/dev/null
	if [ $rc -eq 0 ] && ! grep -q -E '^Traceback|Transition to shutdown' "$LOG_DIR/klippy-$test.log"; then
		echo "PASS"
	else
		echo "FAIL  (klippy exit $rc, log: $LOG_DIR/klippy-$test.log)"
		failed=1
	fi
done
exit $failed
