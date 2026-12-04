// Firmware versions reported by src/scripts/check-version.py ("Version: <version>").
// Client-safe: used by the server to parse the script output and by the wizard to describe it.

const gitVersionRegEx = /Version:\s(v\d+\.\d+\.\d+-\d+-\w+)/;
const anyVersionRegEx = /Version:\s*(\S+)/;

/**
 * The firmware version in check-version.py output: the git version (eg "v2026.12.00-5-g9248f2a5",
 * without a "-dirty" or build suffix) when there is one, otherwise whatever the firmware reported
 * (eg "?-20261203_113419-host" for firmware built without git version information), or undefined
 * when the output has no version at all.
 */
export const parseBoardVersion = (stdout: string): string | undefined => {
	return stdout.match(gitVersionRegEx)?.[1] ?? stdout.match(anyVersionRegEx)?.[1];
};

/**
 * Whether a reported firmware version lacks git version information, so it can't be compared with
 * the Pi's Klipper version. Klipper writes "?" when git couldn't describe the source tree, typically
 * because the firmware was built as root in a checkout owned by another user.
 */
export const isUnversionedFirmware = (version: string) => !/^v\d+\.\d+\.\d+/.test(version);
