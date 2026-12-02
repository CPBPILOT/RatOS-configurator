#!/usr/bin/env bash
# Create (or refresh) the Python 3.9 virtualenv used to run Kalico and the
# RatOS klippy extensions in the dev container. Runs inside the container.
set -euo pipefail

KLIPPER_DIR="${KLIPPER_DIR:-/work/klipper}"
RATOS_DIR="${RATOS_DIR:-/work/RatOS-configurator}"

if [ ! -x /opt/venv/bin/python ]; then
	python3 -m venv /opt/venv
fi

pip install --upgrade pip wheel
# Kalico's pinned runtime requirements (same file the printer installs)
pip install -r "$KLIPPER_DIR/scripts/klippy-requirements.txt"
# RatOS klippy extension requirements
pip install -r "$RATOS_DIR/configuration/klippy/requirements.txt"
# Test tooling
pip install "pytest>=8.3.4" "pytest-xdist>=3.6.1"

python -c "import sys; print('venv ready:', sys.version)"
