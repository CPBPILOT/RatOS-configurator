#!/usr/bin/env bash
# Python requirements helpers for the Klipper/Kalico environment (RatOS INDX Edition).
# Sourced by ratos-update.sh (updates) and ratos-install.sh (image builds), after
# ratos-common.sh, so both install Kalico's requirements the same way.

# Fallbacks so these helpers also work from scripts that don't load ratos-logging.sh
declare -F log_info >/dev/null || log_info() { echo "INFO: $1"; }
declare -F log_warn >/dev/null || log_warn() { echo "WARNING: $1"; }
declare -F log_error >/dev/null || log_error() { echo "ERROR: $1"; }

# Installs the Python requirements of the checked out Klipper tree (Kalico for the RatOS
# INDX Edition) into KLIPPER_ENV. Kalico pins newer packages than RatOS's original Klipper
# (eg Jinja2 3.1, matplotlib), so this runs after the fork migration and before RatOS's own
# requirements (ensure_pip_requirements).
#
# Packages listed in klippy/klippy-requirements-overrides.txt replace Kalico's pins on all
# platforms (eg numpy, which RatOS's pygam needs below 2). On 32-bit Raspberry Pi OS,
# klippy/klippy-requirements-32bit-overrides.txt is applied too, for packages piwheels has
# no armv7l wheel for. (uname can't detect 32-bit: Pi 4s run a 64-bit kernel under the
# 32-bit userland, so the venv's Python is asked instead.)
ensure_klipper_pip_requirements()
{
	log_info "Ensuring Klipper's Python requirements are installed in KLIPPER_ENV" "ensure_klipper_pip_requirements"
	report_status "Installing Klipper Python requirements into Klipper env"

	local req_file="${KLIPPER_DIR}/scripts/klippy-requirements.txt"
	local py_bin="${KLIPPER_ENV}/bin/python"

	if [ ! -f "$req_file" ]; then
		log_warn "No Klipper requirements file at $req_file, skipping" "ensure_klipper_pip_requirements" "REQUIREMENTS_MISSING"
		return 0
	fi
	if [ ! -x "$py_bin" ]; then
		log_error "Python not found in Klipper environment: $py_bin" "ensure_klipper_pip_requirements" "PYTHON_ENV_MISSING"
		echo "Python not found in Klipper environment: $py_bin"
		return 1
	fi

	local bits filtered names
	local override_files=("${SCRIPT_DIR}/../klippy/klippy-requirements-overrides.txt")
	bits=$(run_as_user "${RATOS_USERNAME}" "$py_bin" -c 'import struct; print(struct.calcsize("P") * 8)')
	if [ "$bits" = "32" ]; then
		override_files+=("${SCRIPT_DIR}/../klippy/klippy-requirements-32bit-overrides.txt")
		log_info "32-bit Python detected, applying 32-bit requirement overrides" "ensure_klipper_pip_requirements"
	fi

	# Drop the pins of overridden packages from Kalico's list, then add the overrides
	filtered=$(mktemp)
	names=$(cat "${override_files[@]}" | grep -v -E '^[[:space:]]*(#|$)' | sed -E 's/[[:space:]]*[<>=!~;].*//' | tr '[:upper:]' '[:lower:]')
	awk -v names="$names" '
		BEGIN { n = split(names, a, "\n"); for (i = 1; i <= n; i++) skip[a[i]] = 1 }
		{ name = tolower($0); sub(/^[[:space:]]+/, "", name); sub(/[[:space:]]*[<>=!~;].*/, "", name)
		  if (!(name in skip)) print }' "$req_file" > "$filtered"
	chmod 644 "$filtered"
	local req_args=(-r "$filtered")
	local f
	for f in "${override_files[@]}"; do
		req_args+=(-r "$f")
	done

	echo "Installing Klipper Python requirements from $req_file (this can take several minutes)..."
	local install_output install_result
	install_output=$(run_as_user "${RATOS_USERNAME}" "$py_bin" -m pip install "${req_args[@]}" 2>&1)
	install_result=$?
	rm -f "$filtered"
	if [ $install_result -ne 0 ]; then
		log_error "Failed to install Klipper's Python requirements" "ensure_klipper_pip_requirements" "PIP_INSTALL_FAILED"
		log_error "pip output: $install_output" "ensure_klipper_pip_requirements" "PIP_INSTALL_FAILED"
		echo "Failed to install Klipper's Python requirements"
		echo "$install_output"
		return 1
	fi
	if echo "$install_output" | grep -q "Successfully installed"; then
		log_info "$(echo "$install_output" | grep "Successfully installed")" "ensure_klipper_pip_requirements"
	fi
	log_info "Klipper's Python requirements are installed" "ensure_klipper_pip_requirements"
	return 0
}
