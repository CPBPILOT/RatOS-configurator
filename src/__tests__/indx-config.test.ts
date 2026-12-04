// RatOS INDX Edition: config generation for a printer with the Bondtech INDX smart head.
// Set INDX_DUMP_DIR to write the generated files there (eg for a Kalico batch-mode check,
// see scripts/indx-dev/README.md).
import { describe, expect, test } from 'vitest';
import path from 'path';
import { mkdir, writeFile } from 'fs/promises';
import {
	deserializePrinterConfiguration,
	getFilesToWrite,
	loadSerializedConfig,
	readSerializedConfig,
} from '@/server/routers/printer';
import { SerializedPrinterConfiguration } from '@/zods/printer-configuration';

const fixture = path.join(__dirname, 'fixtures', 'v-core-3-500-indx.json');

const sections = (content: string, name: string) => {
	// Every [name] section's lines, until the next section
	const result: string[][] = [];
	let current: string[] | null = null;
	for (const line of content.split('\n')) {
		if (/^\[/.test(line)) {
			current = line.trim() === `[${name}]` ? [] : null;
			if (current) {
				result.push(current);
			}
		} else if (current) {
			current.push(line);
		}
	}
	return result;
};

describe('Bondtech INDX config generation', async () => {
	const config = await loadSerializedConfig(fixture);
	const files = await getFilesToWrite(config);
	const ratos = files.find((f) => f.fileName === 'RatOS.cfg')?.content ?? '';
	const printer = files.find((f) => f.fileName === 'printer.cfg')?.content ?? '';

	if (process.env.INDX_DUMP_DIR) {
		await mkdir(process.env.INDX_DUMP_DIR, { recursive: true });
		await Promise.all(files.map((f) => writeFile(path.join(process.env.INDX_DUMP_DIR!, f.fileName), f.content)));
	}

	test('renders no undefined values', () => {
		for (const f of files) {
			expect(f.content, f.fileName).not.toMatch(/undefined|\[object /);
		}
	});

	test('connects the INDX toolboard as toolboard_t0 by its RatOS name', () => {
		expect(ratos).toContain('[mcu toolboard_t0]\nserial: /dev/RatOS/bondtech-indx-t0');
	});

	test('keeps the induction heater on watermark control, without PID values', () => {
		const extruderLines = [...sections(ratos, 'extruder'), ...sections(printer, 'extruder')].flat();
		expect(extruderLines).toContain('heater_pin: indx:heater');
		expect(extruderLines).toContain('sensor_type: indx');
		expect(extruderLines).toContain('control: watermark');
		expect(extruderLines.some((l) => /^\s*(control:\s*pid|pid_k[pid]\s*:)/i.test(l))).toBe(false);
		expect(extruderLines.some((l) => /^\s*(sensor_pin|pullup_resistor)\s*:/.test(l))).toBe(false);
	});

	test("uses Bondtech's extruder direction and calibration", () => {
		const user = sections(printer, 'extruder').flat();
		expect(user.find((l) => l.startsWith('dir_pin:'))).toMatch(/^dir_pin: toolboard_t0:e_dir_pin/);
		expect(user.find((l) => l.startsWith('rotation_distance:'))).toMatch(/^rotation_distance: 5\.7/);
	});

	test('configures the TMC2240 with the INDX reference resistor', () => {
		const driver = sections(ratos, 'tmc2240 extruder').flat();
		expect(driver).toContain('rref: 24000');
		expect(driver).toContain('run_current: 0.6');
	});

	test('uses the LIS2DW on I2C and leaves the heatsink fan to [indx]', () => {
		expect(sections(ratos, 'lis2dw toolboard_t0').flat()).toEqual(
			expect.arrayContaining(['i2c_mcu: toolboard_t0', 'i2c_bus: sercom3']),
		);
		expect(ratos).not.toMatch(/^\[heater_fan toolhead_cooling_fan/m);
		expect(ratos).not.toMatch(/^\[adxl345 toolboard_t0\]/m);
	});

	test('includes the INDX files after RatOS macros and homing', () => {
		const at = (s: string) => ratos.indexOf(s);
		expect(at('[include RatOS/indx/homing.cfg]')).toBeGreaterThan(-1);
		expect(at('[include RatOS/indx/scanner.cfg]')).toBeGreaterThan(-1);
		// purge.cfg wraps Bondtech's pickup macros, so it follows them
		expect(at('[include RatOS/indx/purge.cfg]')).toBeGreaterThan(at('[include RatOS/indx/indx-tc-macros.cfg]'));
		for (const ratosInclude of ['[include RatOS/printers/v-core-3/macros.cfg]', '[include RatOS.cfg]']) {
			if (at(ratosInclude) > -1) {
				expect(at('[include RatOS/indx/indx-tc-macros.cfg]')).toBeGreaterThan(at(ratosInclude));
			}
		}
		expect(ratos).toContain('[include RatOS/z-probe/bondtech-indx-load-cell.cfg]');
		expect(ratos).not.toMatch(/^\[probe\]/m);
	});

	test('generates T0-T5 routed to CHANGE_TOOL', () => {
		for (let t = 0; t < 6; t++) {
			const macro = sections(ratos, `gcode_macro T${t}`);
			expect(macro, `T${t}`).toHaveLength(1);
			expect(macro[0]).toContain('variable_active: False');
			expect(macro[0]).toContain(`\tCHANGE_TOOL TOOL=${t}`);
		}
		expect(sections(ratos, 'gcode_macro T6')).toHaveLength(0);
	});

	test('meshes with the scanner, keeping the nozzle off the front docks', () => {
		const mesh = sections(ratos, 'bed_mesh').flat();
		// clearance_y 0 + scanner offset 34.472 + 1 mm margin
		expect(mesh).toContain('mesh_min: 20,36');
		expect(mesh).toContain('zero_reference_position: 250,250');
		expect(ratos).toContain('[include RatOS/indx/scanner.cfg]');
	});

	test('levels and meshes with the nozzle cold', () => {
		expect(
			sections(printer, 'gcode_macro RatOS')
				.flat()
				.find((l) => l.startsWith('variable_preheat_extruder:')),
		).toMatch(/^variable_preheat_extruder: False\b/);
	});

	test('writes TOOL_POSITIONS with placeholder front docks to printer.cfg', () => {
		const tp = sections(printer, 'gcode_macro TOOL_POSITIONS');
		expect(tp).toHaveLength(1);
		const v = (name: string) => tp[0].find((l) => l.startsWith(`variable_${name}:`));
		expect(v('tool_count')).toBe('variable_tool_count: 6');
		expect(v('dock_dir')).toBe('variable_dock_dir: -1');
		expect(v('docks_calibrated')).toBe('variable_docks_calibrated: False');
		expect(v('t5_dock_y')).toMatch(/^variable_t5_dock_y: -26\b/);
		expect(v('t6_x')).toBeUndefined();
		expect(v('purge_enabled')).toBe('variable_purge_enabled: False');
		expect(v('wipe_enabled')).toBe('variable_wipe_enabled: False');
		expect(v('purge_length')).toBe('variable_purge_length: 10.0');
		expect(ratos).not.toContain('[gcode_macro TOOL_POSITIONS]');
	});

	test('drives the radial part cooling blowers from the INDX PCB, with the tachometer', () => {
		const fan = sections(ratos, 'fan');
		expect(fan).toHaveLength(1);
		expect(fan[0]).toEqual(expect.arrayContaining(['pin: toolboard_t0:PA1', 'tachometer_pin: toolboard_t0:PA0']));
		expect(sections(printer, 'fan')).toHaveLength(0);
	});
});

describe('Bondtech INDX purge bucket', async () => {
	const base = await readSerializedConfig(fixture);
	const th = base.toolheads[0];
	const generate = async (purgeBucket: 'none' | 'wipe' | 'purge-and-wipe') => {
		const config: SerializedPrinterConfiguration = {
			...base,
			toolheads: [{ ...th, indx: { ...th.indx!, purgeBucket } }],
		};
		const files = await getFilesToWrite(await deserializePrinterConfiguration(config));
		const printer = files.find((f) => f.fileName === 'printer.cfg')?.content ?? '';
		const ratos = files.find((f) => f.fileName === 'RatOS.cfg')?.content ?? '';
		const tp = sections(printer, 'gcode_macro TOOL_POSITIONS').flat();
		const on = (name: string) => /^variable_\w+: True\b/.test(tp.find((l) => l.startsWith(`variable_${name}:`)) ?? '');
		return { ratos, purge: on('purge_enabled'), wipe: on('wipe_enabled') };
	};

	test('wipes only with a brush (for a prime tower)', async () => {
		const result = await generate('wipe');
		expect(result).toMatchObject({ purge: false, wipe: true });
		expect(result.ratos).toContain('[include RatOS/indx/purge.cfg]');
	});

	test('purges and wipes with a silicone block and brush', async () => {
		expect(await generate('purge-and-wipe')).toMatchObject({ purge: true, wipe: true });
	});
});

describe('Bondtech INDX part cooling', async () => {
	const base = await readSerializedConfig(fixture);
	const withCooling = (
		partCooling: 'radial' | 'cpap',
		partFan: SerializedPrinterConfiguration['toolheads'][number]['partFan'],
	): SerializedPrinterConfiguration => {
		const th = base.toolheads[0];
		return { ...base, toolheads: [{ ...th, partFan, indx: { ...th.indx!, partCooling } }] };
	};

	test('puts a CPAP blower on the control board and sets it up for INDX_FAN_CALIBRATE in printer.cfg', async () => {
		const files = await getFilesToWrite(await deserializePrinterConfiguration(withCooling('cpap', '2pin')));
		const ratos = files.find((f) => f.fileName === 'RatOS.cfg')?.content ?? '';
		const printer = files.find((f) => f.fileName === 'printer.cfg')?.content ?? '';
		const fan = sections(ratos, 'fan').flat();
		expect(fan).toContain('pin: PA8');
		expect(fan.some((l) => l.startsWith('tachometer_pin:'))).toBe(false);
		expect(fan.some((l) => l.startsWith('off_below:'))).toBe(false);
		const override = sections(printer, 'fan').flat().join('\n');
		expect(override).toContain('#min_power:');
		expect(override).toContain('INDX_FAN_CALIBRATE');
		expect(override).not.toMatch(/^off_below:/m);
	});

	test('refuses to generate radial blowers that are not on the INDX PCB', async () => {
		const config = await deserializePrinterConfiguration(withCooling('radial', '2pin'));
		await expect(getFilesToWrite(config)).rejects.toThrow(/INDX PCB/);
	});

	test('refuses to generate a CPAP blower on the INDX PCB', async () => {
		const config = await deserializePrinterConfiguration(withCooling('cpap', '2pin-toolboard'));
		await expect(getFilesToWrite(config)).rejects.toThrow(/control board/);
	});
});

describe('Bondtech INDX extruder driver', async () => {
	const base = await readSerializedConfig(fixture);

	test('talks to the TMC2240 on the INDX even when the extruder rail has a control board motor slot', async () => {
		// The wizard keeps the printer default's motor slot on the extruder rail (eg MOTOR2 on a V-Core 3)
		const config = await deserializePrinterConfiguration({
			...base,
			rails: base.rails.map((r) => (r.axis === 'extruder' ? { ...r, motorSlot: 'MOTOR2' } : r)),
		});
		const files = await getFilesToWrite(config);
		const ratos = files.find((f) => f.fileName === 'RatOS.cfg')?.content ?? '';
		const driver = sections(ratos, 'tmc2240 extruder').flat();
		expect(driver).toEqual(
			expect.arrayContaining([
				'cs_pin: toolboard_t0:PA10',
				'spi_software_mosi_pin: toolboard_t0:PA4',
				'spi_software_miso_pin: toolboard_t0:PA7',
				'spi_software_sclk_pin: toolboard_t0:PA5',
			]),
		);
	});

	test("uses Bondtech's 32 microsteps even when the saved extruder rail has another value", async () => {
		// A rail saved before the INDX was picked keeps its old microstepping (64 on a V-Core 3)
		const config = await deserializePrinterConfiguration({
			...base,
			rails: base.rails.map((r) => (r.axis === 'extruder' ? { ...r, microstepping: 64 } : r)),
		});
		const files = await getFilesToWrite(config);
		const ratos = files.find((f) => f.fileName === 'RatOS.cfg')?.content ?? '';
		const microsteps = sections(ratos, 'extruder')
			.flat()
			.filter((l) => l.startsWith('microsteps:'));
		expect(microsteps.length).toBeGreaterThan(0);
		expect(microsteps.at(-1)).toBe('microsteps: 32');
		expect(sections(ratos, 'tmc2240 extruder').flat()).toContain('interpolate: True');
		// The X rail keeps its own value
		expect(sections(ratos, 'stepper_x').flat()).toContain('microsteps: 64');
	});
});

describe('Bondtech INDX X endstop', async () => {
	const base = await readSerializedConfig(fixture);

	test('uses the INDX endstop connector, with the pull-up, for an X endstop on the head', async () => {
		const th = base.toolheads[0];
		const config = await deserializePrinterConfiguration({
			...base,
			toolheads: [{ ...th, xEndstop: 'endstop-toolboard' }],
		});
		const files = await getFilesToWrite(config);
		const all = files.map((f) => f.content).join('\n');
		expect(all).toContain('endstop_pin: ^toolboard_t0:PA9');
	});
});
