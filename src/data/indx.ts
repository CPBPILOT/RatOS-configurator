// RatOS INDX Edition: wizard defaults for the Bondtech INDX smart head (docs/indx/PLAN.md, Phase 5).
// Client-safe: no server imports.
import type { z } from 'zod';
import type { Extruder, Hotend, Probe } from '@/zods/hardware';
import { IndxSettings, ToolheadConfiguration } from '@/zods/toolhead';
import { partFanOptions, hotendFanOptions } from '@/data/fans';
import { xAccelerometerOptions, yAccelerometerOptions } from '@/data/accelerometers';

/** The hardware an INDX smart head always has (configuration/hotends, extruders, z-probe). */
export const INDX_HARDWARE = {
	hotend: 'bondtech-indx',
	thermistor: 'indx',
	extruder: 'bondtech-indx-dx',
	probe: 'bondtech-indx-load-cell',
	/** Bondtech's [extruder] microsteps for the DX extruder. */
	extruderMicrostepping: 32,
} as const;

export const isIndxToolboard = (toolboard: { smartHead?: string } | null | undefined) =>
	toolboard?.smartHead === 'bondtech-indx';

/** The part fan header for a part cooling type: radial blowers are on the INDX PCB's fan port. */
export const indxRadialPartFanId = '2pin-toolboard';

export const indxPartCoolingOptions = [
	{ id: 'radial' as const, title: 'Dual 40×10 radial blowers (INDX PCB fan port)' },
	{ id: 'cpap' as const, title: 'CPAP blower (control board)' },
];
export const indxDockSideOptions = [
	{ id: 'front' as const, title: 'Front' },
	{ id: 'rear' as const, title: 'Rear' },
];
export const indxPurgeBucketOptions = [
	{ id: 'none' as const, title: 'None' },
	{ id: 'wipe' as const, title: 'Brush only: wipe after each tool change (with a prime tower)' },
	{ id: 'purge-and-wipe' as const, title: 'Silicone block and brush: purge and wipe (no prime tower)' },
];
export const indxScannerOptions = [
	{ id: 'yes' as const, title: 'INDX Eddy Current Scanner fitted' },
	{ id: 'no' as const, title: 'No scanner' },
];

type IndxHardwareLists = {
	hotends: z.infer<typeof Hotend>[];
	extruders: z.infer<typeof Extruder>[];
	probes: z.infer<typeof Probe>[];
};

/**
 * The toolhead with the INDX smart head's fixed hardware selected: hotend, thermistor, extruder,
 * load cell probe, the INDX PCB fan port for the part fan (radial blowers, the default), the
 * on-board LIS2DW, and default INDX settings. Called when the INDX is picked as the toolboard.
 */
export const applyIndxDefaults = <T extends ToolheadConfiguration<any>>(th: T, lists: IndxHardwareLists): T => {
	const find = <H extends { id: string }>(list: H[], id: string, what: string) => {
		const found = list.find((h) => h.id === id);
		if (found == null) {
			throw new Error(`Bondtech INDX ${what} "${id}" not found`);
		}
		return found;
	};
	const indx = IndxSettings.parse(th.indx ?? {});
	const result: T = {
		...th,
		hotend: find(lists.hotends, INDX_HARDWARE.hotend, 'hotend'),
		thermistor: INDX_HARDWARE.thermistor,
		extruder: find(lists.extruders, INDX_HARDWARE.extruder, 'extruder'),
		probe: find(lists.probes, INDX_HARDWARE.probe, 'probe'),
		indx,
	};
	const partFan = partFanOptions(null, result).find((f) => f.id === indxRadialPartFanId);
	if (partFan != null && indx.partCooling === 'radial') {
		result.partFan = partFan;
	}
	// The INDX heatsink fan belongs to [indx]; any toolboard header satisfies the schema and isn't rendered
	const hotendFan = hotendFanOptions(null, result).find((f) => f.id === '2pin-toolboard');
	if (hotendFan != null) {
		result.hotendFan = hotendFan;
	}
	const xAccel = xAccelerometerOptions(null, result).find((a) => a.id === 'toolboard');
	const yAccel = yAccelerometerOptions(null, result).find((a) => a.id === 'toolboard');
	if (xAccel != null) {
		result.xAccelerometer = xAccel;
	}
	if (yAccel != null) {
		result.yAccelerometer = yAccel;
	}
	return result;
};

/**
 * Problems with a toolhead's INDX-related hardware, as messages (empty when fine). Checked when
 * the config is generated rather than in the toolhead schema: the wizard validates toolheads on
 * the server for every board and option list, and a schema error there would block the very
 * step that fixes it (eg the toolboard list, after switching away from the INDX).
 */
export const getIndxConfigurationErrors = (th: ToolheadConfiguration<any>): string[] => {
	const errors: string[] = [];
	const toolCommand = `T${th.toolNumber ?? 0}`;
	if (!isIndxToolboard(th.toolboard)) {
		const indxParts = [
			th.hotend.id === INDX_HARDWARE.hotend ? 'hotend' : null,
			th.thermistor === INDX_HARDWARE.thermistor ? 'temperature sensor' : null,
			th.extruder.id === INDX_HARDWARE.extruder ? 'extruder' : null,
			th.probe?.id === INDX_HARDWARE.probe ? 'load cell probe' : null,
		].filter((p) => p != null);
		if (indxParts.length > 0) {
			errors.push(
				`${toolCommand}: the Bondtech INDX ${indxParts.join(', ')} only work with the Bondtech INDX toolboard. Select the INDX as the toolboard, or pick other hardware.`,
			);
		}
		return errors;
	}
	const indx = IndxSettings.parse(th.indx ?? {});
	if (indx.partCooling === 'radial' && th.partFan.id !== indxRadialPartFanId) {
		errors.push(
			`${toolCommand}: Bondtech INDX radial part cooling blowers connect to the fan port on the INDX PCB. Select "Dual 40×10 radial blowers" again under Part cooling.`,
		);
	}
	if (indx.partCooling === 'cpap' && th.partFan.id.endsWith('-toolboard')) {
		errors.push(
			`${toolCommand}: a CPAP blower for the Bondtech INDX connects to the control board, not the INDX PCB. Pick a control board header for the CPAP blower.`,
		);
	}
	return errors;
};

/**
 * The toolhead with the INDX-only hardware replaced by the printer's defaults (`defaults` is the
 * printer definition's default toolhead). Called when the INDX stops being the toolboard.
 */
export const removeIndxHardware = <T extends ToolheadConfiguration<any>>(
	th: T,
	defaults: ToolheadConfiguration<any> | null | undefined,
): T => {
	const result: T = { ...th, indx: undefined };
	if (defaults == null) {
		return result;
	}
	if (th.hotend.id === INDX_HARDWARE.hotend || th.thermistor === INDX_HARDWARE.thermistor) {
		result.hotend = defaults.hotend;
		result.thermistor = defaults.thermistor;
	}
	if (th.extruder.id === INDX_HARDWARE.extruder) {
		result.extruder = defaults.extruder;
	}
	if (th.probe?.id === INDX_HARDWARE.probe) {
		result.probe = defaults.probe;
	}
	if (th.xAccelerometer?.id === 'toolboard') {
		result.xAccelerometer = defaults.xAccelerometer;
	}
	if (th.yAccelerometer?.id === 'toolboard') {
		result.yAccelerometer = defaults.yAccelerometer;
	}
	return result;
};
