import { describe, expect, test } from 'vitest';
import { isUnversionedFirmware, parseBoardVersion } from '@/helpers/board-version';

describe('board firmware version', () => {
	test('reads a git version', () => {
		expect(parseBoardVersion('Checking...\nVersion: v2026.12.00-5-g9248f2a5\nVersion Check Complete\n')).toBe(
			'v2026.12.00-5-g9248f2a5',
		);
		expect(parseBoardVersion('Version: v0.12.0-427-g3b4b3e7b-dirty-20250101_120000-pi\n')).toBe(
			'v0.12.0-427-g3b4b3e7b',
		);
		expect(isUnversionedFirmware('v2026.12.00-5-g9248f2a5')).toBe(false);
	});

	test('reports firmware built without git version information', () => {
		const version = parseBoardVersion('Version: ?-20261203_113419-ip-10-0-129-128\nVersion Check Complete\n');
		expect(version).toBe('?-20261203_113419-ip-10-0-129-128');
		expect(isUnversionedFirmware(version!)).toBe(true);
	});

	test('returns nothing when the output has no version', () => {
		expect(parseBoardVersion('Version Check Complete\n')).toBeUndefined();
	});
});
