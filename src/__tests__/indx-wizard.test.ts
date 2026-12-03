// RatOS INDX Edition: wizard behaviour for the Bondtech INDX smart head (docs/indx/PLAN.md, Phase 5).
import { describe, expect, test } from 'vitest';
import path from 'path';
import { deserializePrinterConfiguration, parseDirectory, readSerializedConfig } from '@/server/routers/printer';
import { applyIndxDefaults, INDX_HARDWARE } from '@/data/indx';
import { partFanOptions } from '@/data/fans';
import { Extruder, Hotend, Probe } from '@/zods/hardware';
import { ToolheadConfiguration } from '@/zods/toolhead';
import { BoardID } from '@/zods/boards';

const fixture = path.join(__dirname, 'fixtures', 'v-core-3-500-indx.json');

describe('Bondtech INDX wizard', async () => {
	const base = await readSerializedConfig(fixture);
	const config = await deserializePrinterConfiguration(base);
	const indxToolhead = config.toolheads[0];
	const lists = {
		hotends: await parseDirectory('hotends', Hotend),
		extruders: await parseDirectory('extruders', Extruder),
		probes: await parseDirectory('z-probe', Probe),
	};

	test('selects the smart head hardware when the INDX becomes the toolboard', () => {
		// A conventional toolhead that has just been switched to the INDX toolboard
		const conventional = {
			...indxToolhead,
			hotend: lists.hotends.find((h) => h.id === 'dragonfly')!,
			thermistor: 'ATC Semitec 104GT-2',
			extruder: lists.extruders.find((e) => e.id === 'bmg')!,
			probe: undefined,
			partFan: partFanOptions(null, indxToolhead).find((f) => f.id === '4pin')!,
			xAccelerometer: undefined,
			yAccelerometer: undefined,
			indx: undefined,
		} as ToolheadConfiguration<any>;
		const result = applyIndxDefaults(conventional, lists);
		expect(result.hotend.id).toBe(INDX_HARDWARE.hotend);
		expect(result.thermistor).toBe(INDX_HARDWARE.thermistor);
		expect(result.extruder.id).toBe(INDX_HARDWARE.extruder);
		expect(result.probe?.id).toBe(INDX_HARDWARE.probe);
		expect(result.partFan.id).toBe('2pin-toolboard');
		expect(result.xAccelerometer?.id).toBe('toolboard');
		expect(result.yAccelerometer?.id).toBe('toolboard');
		expect(result.indx).toEqual({ toolCount: 6, dockSide: 'front', hasScanner: true, partCooling: 'radial' });
		expect(ToolheadConfiguration.safeParse(result).success).toBe(true);
	});

	test('keeps INDX settings already chosen', () => {
		const result = applyIndxDefaults(
			{ ...indxToolhead, indx: { toolCount: 4, dockSide: 'rear', hasScanner: false, partCooling: 'radial' } },
			lists,
		);
		expect(result.indx).toEqual({ toolCount: 4, dockSide: 'rear', hasScanner: false, partCooling: 'radial' });
	});

	test('keeps a CPAP blower on its control board header', () => {
		const cpapFan = partFanOptions(null, indxToolhead).find((f) => f.id === '2pin')!;
		const result = applyIndxDefaults(
			{ ...indxToolhead, partFan: cpapFan, indx: { ...indxToolhead.indx!, partCooling: 'cpap' } },
			lists,
		);
		expect(result.partFan.id).toBe('2pin');
	});

	test('rejects the INDX hotend, extruder and load cell without the INDX toolboard', async () => {
		const th = base.toolheads[0];
		await expect(
			deserializePrinterConfiguration({
				...base,
				toolheads: [{ ...th, toolboard: BoardID.parse('btt-ebb36-12'), indx: undefined }],
			}),
		).rejects.toThrow(/only work with the Bondtech INDX toolboard/);
	});
});
