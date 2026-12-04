// RatOS INDX Edition: config generation for the Bondtech INDX tool changer (a toolhead whose
// toolboard has smartHead 'bondtech-indx'). See docs/indx/PLAN.md, Phase 4.
import { readFileSync } from 'fs';
import path from 'path';
import { serverSchema } from '@/env/schema.mjs';
import { IndxSettings } from '@/zods/toolhead';

export const defaultIndxSettings = (): IndxSettings => IndxSettings.parse({});

/**
 * Includes for RatOS.cfg. They must come after RatOS's own homing and macros: INDX's M104/M109
 * chain to RatOS's through rename_existing, and indx/homing.cfg replaces the [ratos_homing] gcode.
 */
export const renderIndxIncludes = (settings: IndxSettings): string => {
	const includes = [
		'[include RatOS/indx/hardware.cfg]',
		settings.hasScanner ? '[include RatOS/indx/scanner.cfg]' : null,
		'[include RatOS/indx/indx-tc-macros.cfg]',
		// Always included: purge_enabled in TOOL_POSITIONS turns it on, so a bucket fitted later
		// needs only that change
		'[include RatOS/indx/purge.cfg]',
		'[include RatOS/indx/indx-cal.cfg]',
		'[include RatOS/indx/homing.cfg]',
	];
	return includes.filter((l) => l != null).join('\n');
};

/**
 * T0..Tn for slicers and frontends, routed to Bondtech's CHANGE_TOOL. `ratosVariables` are the
 * variable_ lines RatOS gives its toolhead macros (read by other RatOS macros, eg M104's
 * temperature_offset). variable_active is maintained by INDX.
 */
export const renderIndxToolMacros = (settings: IndxSettings, ratosVariables: string[]): string => {
	const variables = ratosVariables.filter((l) => !/^variable_active\s*:/.test(l));
	const macros: string[] = [];
	for (let t = 0; t < settings.toolCount; t++) {
		macros.push(
			[`[gcode_macro T${t}]`, `variable_active: False`, ...variables, `gcode:`, `	CHANGE_TOOL TOOL=${t}`].join('\n'),
		);
	}
	return macros.join('\n\n');
};

/** The scanner's Y offset from the nozzle (configuration/indx/scanner.cfg, Smart Head CAD). */
export const INDX_SCANNER_Y_OFFSET = 34.472;

/**
 * [bed_mesh] settings for the INDX scanner (Bondtech's guidance). Mesh points are scanner
 * positions, 34.5 mm behind the nozzle, so with front docks mesh_min Y keeps the nozzle behind
 * the clearance line. The mesh is zeroed at the load cell's Z home point (the bed centre, where
 * INDX probes with probe_x/probe_y at -1), so the scanner only supplies the bed shape.
 */
export const renderIndxMeshSection = (settings: IndxSettings, size: { x: number; y: number }): string => {
	if (!settings.hasScanner) {
		return '';
	}
	const geometry = placeholderIndxDockGeometry(settings, size);
	const lines = ['[bed_mesh]'];
	if (settings.dockSide === 'front') {
		const minY = Math.max(20, Math.ceil(geometry.clearanceY + INDX_SCANNER_Y_OFFSET + 1));
		lines.push(
			`# Front docks: the nozzle (${INDX_SCANNER_Y_OFFSET} mm in front of the scanner) stays behind clearance_y.`,
			'# If you change clearance_y in TOOL_POSITIONS, set mesh_min Y to at least clearance_y + 36 in printer.cfg.',
			`mesh_min: 20,${minY}`,
		);
	}
	lines.push(`zero_reference_position: ${size.x / 2},${size.y / 2}`);
	return lines.join('\n');
};

export type IndxDockGeometry = {
	dockDir: -1 | 1;
	clearanceY: number;
	tools: { x: number; dockY: number }[];
};

/**
 * Placeholder dock geometry until the docks are measured: tools spread evenly across X, docks
 * 26 mm past the bed edge on the dock side (Bondtech's default distance), and the clearance line
 * at that bed edge (Bondtech: at least 26 mm from the docks).
 */
export const placeholderIndxDockGeometry = (settings: IndxSettings, size: { x: number; y: number }) => {
	const front = settings.dockSide === 'front';
	const clearanceY = front ? 0 : size.y;
	const dockY = front ? -26 : size.y + 26;
	const tools = Array.from({ length: settings.toolCount }, (_, t) => ({
		x: Math.round((size.x * (t + 0.5) * 10) / settings.toolCount) / 10,
		dockY,
	}));
	return { dockDir: front ? -1 : 1, clearanceY, tools } satisfies IndxDockGeometry;
};

const setVariable = (template: string, name: string, value: string) => {
	const re = new RegExp(`^variable_${name}:.*$`, 'm');
	if (!re.test(template)) {
		throw new Error(`INDX TOOL_POSITIONS template has no variable_${name}`);
	}
	return template.replace(re, `variable_${name}: ${value}`);
};

/**
 * Bondtech's [gcode_macro TOOL_POSITIONS] (configuration/indx/tool-positions.template) with this
 * printer's tool count, dock side and placeholder positions. Written to printer.cfg, where it's
 * edited after the docks are measured.
 */
export const renderIndxToolPositions = (settings: IndxSettings, size: { x: number; y: number }): string => {
	const environment = serverSchema.parse(process.env);
	let template = readFileSync(
		path.join(environment.RATOS_CONFIGURATION_PATH, 'indx', 'tool-positions.template'),
		'utf8',
	);
	// Drop the template's own header (it describes the template, not the printer)
	template = template.slice(template.indexOf('#####'));
	const geometry = placeholderIndxDockGeometry(settings, size);
	template = setVariable(template, 'tool_count', `${settings.toolCount}`);
	template = setVariable(template, 'dock_dir', `${geometry.dockDir}`);
	template = setVariable(
		template,
		'clearance_y',
		`${geometry.clearanceY}        # placeholder: measure, see above (${settings.dockSide} docks)`,
	);
	template = setVariable(template, 'docks_calibrated', 'False');
	const purge = settings.purgeBucket === 'purge-and-wipe';
	const wipe = settings.purgeBucket !== 'none';
	const savePositions = '        # save the positions (see above) before printing';
	template = setVariable(template, 'purge_enabled', purge ? `True${savePositions}` : 'False');
	template = setVariable(template, 'wipe_enabled', wipe ? `True${savePositions}` : 'False');
	const lines = template.split('\n');
	const first = lines.findIndex((l) => /^variable_t\d+_x:/.test(l));
	const last = lines.length - 1 - [...lines].reverse().findIndex((l) => /^variable_t\d+_dock_y:/.test(l));
	if (first < 0 || last >= lines.length || last < first) {
		throw new Error('INDX TOOL_POSITIONS template has no per-tool positions');
	}
	const toolLines = geometry.tools.flatMap((tool, t) => [
		...(t > 0 ? ['#'] : []),
		`variable_t${t}_x:      ${tool.x.toFixed(1)}   # placeholder until measured (CALIBRATE_DOCK_X TOOL=${t})`,
		`variable_t${t}_dock_y: ${tool.dockY}   # placeholder until measured`,
	]);
	lines.splice(first, last - first + 1, ...toolLines);
	// TOOL_POSITIONS only holds variables; give its empty gcode an indented line like other macros
	const gcode = lines.findIndex((l) => /^gcode:\s*$/.test(l));
	if (gcode >= 0 && !/^\s+\S/.test(lines[gcode + 1] ?? '')) {
		lines.splice(gcode + 1, 0, '\t# Holds the INDX tool settings and positions; no commands.');
	}
	return [
		'#############################################################################################################',
		'### BONDTECH INDX TOOL CHANGER',
		`### ${settings.toolCount} tools, docks at the ${settings.dockSide}. The dock positions below are PLACEHOLDERS.`,
		'### Measure each dock (see the INDX calibration steps), enter the values here, set docks_calibrated: True',
		'### and RESTART. Until then INDX refuses every move into a dock. Make sure the Y travel ([stepper_y]',
		`### position_${settings.dockSide === 'front' ? 'min' : 'max'}) reaches the docks.`,
		'#############################################################################################################',
		lines.join('\n').trim(),
	].join('\n');
};

/** The part cooling fan's tachometer on the INDX PCB (Bondtech's part_cooling_tacho, next to the fan on PA1). */
export const INDX_PART_FAN_TACH_PIN = 'PA0';

/**
 * Extra [fan] lines for the INDX part cooling (RatOS.cfg). Radial blowers are on the INDX PCB's
 * fan port, which has a tachometer. A CPAP blower is on the control board; see
 * renderIndxPartCoolingOverrides for its printer.cfg settings.
 */
export const renderIndxPartFanLines = (settings: IndxSettings, toolboardPinPrefix: string): string[] =>
	settings.partCooling === 'radial'
		? [
				'# Bondtech INDX: dual 40x10 radial blowers on the INDX PCB fan port',
				`tachometer_pin: ${toolboardPinPrefix}${INDX_PART_FAN_TACH_PIN}`,
			]
		: ['# Bondtech INDX: remote CPAP blower. Set its min_power in printer.cfg (never off_below).'];

/**
 * printer.cfg [fan] overrides for a CPAP blower (empty for radial blowers). The INDX heater's
 * safety model learns how much the fan cools the nozzle (INDX_FAN_CALIBRATE), and Bondtech's
 * calibration notes say a blower must use min_power, not off_below, for that fit to work.
 */
export const renderIndxPartCoolingOverrides = (settings: IndxSettings): string => {
	if (settings.partCooling !== 'cpap') {
		return '';
	}
	return [
		'[fan]',
		'# Bondtech INDX with CPAP part cooling. The INDX safety model learns how much the blower cools the',
		'# nozzle, so the blower must respond across the whole commanded range: use min_power, never off_below.',
		'# Set min_power to the lowest power your blower actually turns at. Then calibrate with the hose attached:',
		'# INDX_CALIBRATE with the fan off, then INDX_FAN_CALIBRATE BREAKS=50 MIN_SPEED=0.01 HOLD_TIME=20 with the',
		'# nozzle at print height over a clean plate, then SAVE_CONFIG. Re-run both if you change the duct or hose.',
		'#min_power: 0.14',
	].join('\n');
};
