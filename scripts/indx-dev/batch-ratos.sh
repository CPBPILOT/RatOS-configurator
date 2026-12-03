#!/usr/bin/env bash
# Run a RatOS printer config through Kalico in batch mode (no hardware attached).
#
# Mirrors a RatOS printer:
#   - printer_data/config/RatOS -> this repo's configuration/ folder
#   - RatOS klippy extensions symlinked into klippy/extras (like ratos-common.sh);
#     modules Kalico already ships (eg gcode_shell_command) are left alone
#   - MCUs simulated from data dictionaries built by build-dicts.sh
#
# Usage (on the host):
#   scripts/indx-dev/batch-ratos.sh <config-dir> <gcode-file> [-d mcu=dict ...]
#
#   <config-dir>  folder with printer.cfg (and RatOS.cfg etc.); copied to a
#                 scratch printer_data, with /home/pi/printer_data rewritten
#   <gcode-file>  G-code to run
#   -d ...        extra dictionaries, eg: -d indxmcu=/work/klipper/dict/bondtech_indx.dict
#                 (default: Octopus 1.1 main mcu + Raspberry Pi host mcu "rpi")
#
# Results: ../.indx-batch/klippy.log (exit code is klippy's)
set -euo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
REPO_DIR="$(cd -- "$SCRIPT_DIR/../.." && pwd)"
WORK_DIR="$(cd -- "$REPO_DIR/.." && pwd)"
REPO_NAME="$(basename "$REPO_DIR")"
KLIPPER="$WORK_DIR/klipper"
TREE="$WORK_DIR/klipper-batch"
OUT="$WORK_DIR/.indx-batch"

if [ $# -lt 2 ]; then
	sed -n '2,22p' "$0"
	exit 2
fi
cfg_src="$(cd -- "$1" && pwd)"
gcode_src="$(realpath "$2")"
shift 2

# 1. Kalico worktree at the klipper clone's current HEAD (keeps that clone clean)
head="$(git -C "$KLIPPER" rev-parse HEAD)"
if [ ! -e "$TREE/.git" ]; then
	git -C "$KLIPPER" worktree add -q --detach "$TREE" "$head"
else
	git -C "$TREE" checkout -q --detach "$head"
fi

# 2. Register RatOS klippy extensions (relative links work on host and in container)
link_ext() { # <source-dir-rel-to-WORK_DIR> <dest-dir>
	local src_rel="$1" dest_dir="$2" f name dest up
	up="$(realpath --relative-to="$dest_dir" "$WORK_DIR")"
	for f in "$WORK_DIR/$src_rel"/*.py; do
		name="$(basename "$f")"
		dest="$dest_dir/$name"
		if [ -e "$dest" ] && [ ! -L "$dest" ]; then
			echo "  extension $name: built into Kalico, using Kalico's"
			continue
		fi
		ln -sfn "$up/$src_rel/$name" "$dest"
	done
}
link_ext "$REPO_NAME/configuration/klippy" "$TREE/klippy/extras"
link_ext "$REPO_NAME/configuration/klippy/kinematics" "$TREE/klippy/kinematics"

# Batch mode writes G-code responses (errors, M118, RESPOND) back to the input file, so they are
# lost. This test-only extension copies them into klippy.log as "gcode response: ...".
cat > "$TREE/klippy/extras/batch_log_responses.py" <<'PYEOF'
# Test harness only (scripts/indx-dev/batch-ratos.sh): log G-code responses in batch mode.
import logging


class BatchLogResponses:
    def __init__(self, config):
        gcode = config.get_printer().lookup_object("gcode")
        gcode.register_output_handler(
            lambda msg: logging.info("gcode response: %s", msg.strip())
        )


def load_config(config):
    return BatchLogResponses(config)
PYEOF

# 3. Scratch printer_data with the RatOS symlink
rm -rf "$OUT"
mkdir -p "$OUT/printer_data/config" "$OUT/printer_data/logs" "$OUT/printer_data/gcodes"
cp -a "$cfg_src"/. "$OUT/printer_data/config/"
ln -sfn "../../../$REPO_NAME/configuration" "$OUT/printer_data/config/RatOS"
grep -rl '/home/pi/printer_data' "$OUT/printer_data/config" --include='*.cfg' 2>/dev/null |
	xargs -r sed -i 's#/home/pi/printer_data#/work/.indx-batch/printer_data#g'
cp "$gcode_src" "$OUT/test.gcode"
printf '\n[batch_log_responses]\n' >> "$OUT/printer_data/config/printer.cfg"

# 4. Run klippy in the dev container
dicts="-d /work/klipper/dict/stm32f446.dict -d rpi=/work/klipper/dict/linuxprocess.dict"
set +e
"$SCRIPT_DIR/run.sh" "cd /work/klipper-batch && python -m klippy \
	/work/.indx-batch/printer_data/config/printer.cfg \
	-i /work/.indx-batch/test.gcode -o /work/.indx-batch/out.serial -v \
	$dicts $* -l /work/.indx-batch/klippy.log"
rc=$?
set -e
echo "klippy exit code: $rc (log: $OUT/klippy.log)"
exit $rc
