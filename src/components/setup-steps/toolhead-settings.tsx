import { useCallback, useEffect, useRef, useState } from 'react';
import { useToolheadConfiguration } from '@/hooks/useToolheadConfiguration';
import { stringToTitleObject } from '@/utils/serialization';
import { IndxSettings, PartialToolheadConfiguration, ToolOrAxis, ToolheadConfiguration } from '@/zods/toolhead';
import { Dropdown, DropdownWithPrinterQuery } from '@/components/forms/dropdown';
import { Spinner } from '@/components/common/spinner';
import { twMerge } from 'tailwind-merge';
import { badgeBackgroundColorStyle, badgeBorderColorStyle, badgeTextColorStyle } from '@/components/common/badge';
import { WarningMessage } from '@/components/warning-message';
import { Nozzle } from '@/zods/hardware';
import { TextInput } from '@/components/forms/text-input';
import { z } from 'zod';
import { Strong } from '@/components/ui/typography';
import { fanHelp, partFanOptions } from '@/data/fans';
import { Card } from '@/components/common/card';
import { CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
	indxDockSideOptions,
	indxPartCoolingOptions,
	indxRadialPartFanId,
	indxScannerOptions,
	indxPurgeBucketOptions,
	isIndxToolboard,
} from '@/data/indx';

interface ToolheadSettingsProps {
	toolOrAxis: ToolOrAxis;
}

type ToolheadSettingsErrors = z.typeToFlattenedError<ToolheadConfiguration<any>>;

export const ToolheadSettings: React.FC<ToolheadSettingsProps> = (props) => {
	const { toolhead, setToolhead } = useToolheadConfiguration(props.toolOrAxis);
	const [errors, setErrors] = useState<ToolheadSettingsErrors | null>(null);

	const setToolheadFields = useCallback(
		(changes: NonNullable<PartialToolheadConfiguration>): void => {
			const updated = toolhead.getChangeSet(changes);
			if (updated?.success && updated.data && Object.keys(updated.data).length > 0) {
				const ret = setToolhead({ ...toolhead.getConfig(), ...updated.data });
				ret.then((res) => {
					if (!res.success) {
						setErrors(res.error.formErrors);
					} else if (res.data != null) {
						setErrors(null);
					}
				});
			} else if (!updated?.success) {
				setErrors(updated?.error.formErrors ?? null);
			} else {
				setErrors(null);
			}
		},
		[toolhead, setToolhead],
	);
	const setToolheadField = useCallback(
		<F extends keyof ToolheadConfiguration<any>, V extends ToolheadConfiguration<any>[F]>(field: F, value: V): void =>
			setToolheadFields({ [field]: value }),
		[setToolheadFields],
	);
	const isIndx = isIndxToolboard(toolhead?.getToolboard());
	const indx = isIndx ? toolhead.getIndxSettings() : null;
	const setIndx = useCallback(
		(changes: Partial<IndxSettings>) => {
			const updated = IndxSettings.parse({ ...toolhead.getIndxSettings(), ...changes });
			const fields: NonNullable<PartialToolheadConfiguration> = { indx: updated };
			if (changes.partCooling != null && changes.partCooling !== toolhead.getIndxSettings().partCooling) {
				// Radial blowers are on the INDX PCB fan port, a CPAP blower on a control board header
				const options = partFanOptions(null, toolhead.getConfig());
				const fan =
					changes.partCooling === 'radial'
						? options.find((f) => f.id === indxRadialPartFanId)
						: options.find((f) => !f.id.endsWith('-toolboard'));
				if (fan != null) {
					fields.partFan = fan;
				}
			}
			setToolheadFields(fields);
		},
		[toolhead, setToolheadFields],
	);

	if (toolhead == null) {
		return (
			<Card className={twMerge('col-span-1')}>
				<CardHeader className="border-b border-border">
					<CardTitle>Toolhead...</CardTitle>
					<CardDescription>Configure the hardware installed on your toolhead...</CardDescription>
				</CardHeader>
				<CardContent className="grid grid-cols-1 gap-4 border-b border-border @xs:grid-cols-2">
					<div className="flex h-96 items-center justify-center">
						<Spinner />
					</div>
				</CardContent>
			</Card>
		);
	}

	return (
		<Card className={twMerge('col-span-1')}>
			<CardHeader className="border-b border-border">
				<CardTitle>Toolhead {toolhead.getToolCommand()} Hardware</CardTitle>
				<CardDescription>
					Configure the hardware installed on {toolhead.getDescription().toLocaleLowerCase()}
					{isIndx &&
						'. The Bondtech INDX Smart Head has its hotend, temperature sensor, extruder, load cell probe and heatsink fan built in.'}
				</CardDescription>
			</CardHeader>
			<CardContent className="grid grid-cols-1 gap-4 border-b border-border @xs:grid-cols-2">
				<div className="cols w-full">
					<DropdownWithPrinterQuery
						query="hotends"
						disabled={isIndx}
						value={toolhead.getHotend()}
						error={errors?.fieldErrors.hotend?.join('\n')}
						label="Hotend"
						onSelect={(value) => setToolheadField('hotend', value)}
					/>
				</div>
				<div>
					<DropdownWithPrinterQuery
						label="Hotend Thermistor"
						query="thermistors"
						disabled={isIndx}
						error={errors?.fieldErrors.thermistor?.join('\n')}
						onSelect={(thermistor) => setToolheadField('thermistor', thermistor.id)}
						value={stringToTitleObject(toolhead.getThermistor())}
					/>
				</div>
				<div>
					<Dropdown
						label="Nozzle Type"
						onSelect={(value) => setToolheadField('nozzle', { ...toolhead.getNozzle(), type: value.id })}
						error={errors?.fieldErrors.nozzle?.join('\n')}
						options={Object.values(Nozzle.shape.type.Values).map(stringToTitleObject)}
						value={stringToTitleObject(toolhead.getNozzle().type)}
					/>
				</div>
				<div>
					<TextInput
						type="number"
						label="Nozzle Diameter"
						error={errors?.fieldErrors.nozzle?.join('\n')}
						defaultValue={toolhead.getNozzle().diameter}
						onBlur={(e) =>
							setToolheadField('nozzle', { ...toolhead.getNozzle(), diameter: parseFloat(e.target.value) })
						}
						inputMode="decimal"
						step={0.1}
						min={0.2}
						max={1.8}
					/>
				</div>
				{toolhead.getToolboard()?.alternativePT1000Resistor && toolhead.getThermistor() === 'PT1000' && (
					<div className="col-span-full">
						<WarningMessage title="RatOS uses your toolboards alternate pullup resistor setting">
							Your toolboard has an option to use a separate pullup resistor for PT1000 sensors. This is usually done by
							inserting a jumper. Make sure you read the documentation for your board on how to enable the alternative
							resistor or you'll get ADC temperature errors in klipper.
						</WarningMessage>
					</div>
				)}
				<div>
					<DropdownWithPrinterQuery
						label="Extruder"
						query="extruders"
						disabled={isIndx}
						error={errors?.fieldErrors.extruder?.join('\n')}
						onSelect={(value) => setToolheadField('extruder', value)}
						value={toolhead.getExtruder()}
					/>
				</div>
				<div>
					<DropdownWithPrinterQuery
						label="Probe"
						query="probes"
						disabled={isIndx}
						canClear={toolhead.getTool() === 1}
						error={errors?.fieldErrors.probe?.join('\n')}
						onSelect={(value) => setToolheadField('probe', value ?? undefined)}
						value={toolhead.getProbe()}
						nothingSelectedText="None"
					/>
				</div>
				<div>
					<DropdownWithPrinterQuery
						vars={{ toolOrAxis: toolhead.getTool(), config: {} }}
						serializedPrinterConfiguration="config"
						label="Filament Sensor"
						query="filamentSensorOptions"
						canClear={true}
						error={errors?.fieldErrors.filamentSensor?.join('\n')}
						onSelect={(value) => setToolheadField('filamentSensor', value ?? undefined)}
						value={toolhead.getFilamentSensor()}
						nothingSelectedText="None"
						noOptionsText="No filament sensors are supported by the selected toolboard and/or controlboard."
					/>
				</div>
			</CardContent>
			<CardContent className="grid grid-cols-1 gap-4 border-b border-border @sm:grid-cols-2">
				<div>
					<DropdownWithPrinterQuery
						vars={{ toolOrAxis: toolhead.getTool(), config: {} }}
						serializedPrinterConfiguration="config"
						label="X Endstop"
						error={errors?.fieldErrors.xEndstop?.join('\n')}
						query="xEndstops"
						onSelect={(value) => setToolheadField('xEndstop', value)}
						value={toolhead.getXEndstop()}
					/>
				</div>
				<div>
					<DropdownWithPrinterQuery
						vars={{ toolOrAxis: toolhead.getTool(), config: {} }}
						serializedPrinterConfiguration="config"
						label="Y Endstop"
						error={errors?.fieldErrors.yEndstop?.join('\n')}
						query="yEndstops"
						onSelect={(value) => setToolheadField('yEndstop', value)}
						value={toolhead.getYEndstop()}
					/>
				</div>
			</CardContent>
			{indx != null && (
				<>
					<CardContent className="border-b border-border">
						<CardTitle className="text-base font-medium">INDX tools & docks</CardTitle>
						<CardDescription className="text-sm text-zinc-500 dark:text-zinc-400">
							The dock positions are measured on the printer after the first boot. Until then RatOS writes placeholder
							positions to printer.cfg and INDX refuses to move into the docks.
						</CardDescription>
					</CardContent>
					<CardContent className="grid grid-cols-1 gap-4 border-b border-border @sm:grid-cols-2">
						<div>
							<TextInput
								type="number"
								label="Number of tools"
								error={errors?.fieldErrors.indx?.join('\n')}
								defaultValue={indx.toolCount}
								onBlur={(e) => {
									const toolCount = parseInt(e.target.value, 10);
									if (Number.isInteger(toolCount) && toolCount >= 1 && toolCount <= 20) {
										setIndx({ toolCount });
									}
								}}
								inputMode="numeric"
								step={1}
								min={1}
								max={20}
							/>
						</div>
						<div>
							<Dropdown
								label="Dock side"
								options={indxDockSideOptions}
								value={indxDockSideOptions.find((o) => o.id === indx.dockSide)}
								onSelect={(o) => setIndx({ dockSide: o.id })}
							/>
						</div>
						<div>
							<Dropdown
								label="Bed scanner"
								options={indxScannerOptions}
								value={indxScannerOptions.find((o) => o.id === (indx.hasScanner ? 'yes' : 'no'))}
								onSelect={(o) => setIndx({ hasScanner: o.id === 'yes' })}
							/>
						</div>
						<div>
							<Dropdown
								label="Part cooling"
								options={indxPartCoolingOptions}
								error={errors?.formErrors.join('\n') || undefined}
								value={indxPartCoolingOptions.find((o) => o.id === indx.partCooling)}
								onSelect={(o) => setIndx({ partCooling: o.id })}
							/>
						</div>
						<div>
							<Dropdown
								label="Purge bucket"
								help="A waste bucket on the frame. After every tool change the tool heats over the bucket and is wiped through a brush, and with a silicone block also purged, before it prints. Wipe only is for prints with a prime tower. Calibrate the positions after the docks."
								options={indxPurgeBucketOptions}
								value={indxPurgeBucketOptions.find((o) => o.id === indx.purgeBucket)}
								onSelect={(o) => setIndx({ purgeBucket: o.id })}
							/>
						</div>
					</CardContent>
				</>
			)}
			<CardContent
				className={twMerge(
					'grid grid-cols-1 gap-4 border-b border-border @sm:grid-cols-2',
					indx?.partCooling === 'radial' && 'hidden',
				)}
			>
				<div>
					<DropdownWithPrinterQuery
						vars={{ toolOrAxis: toolhead.getTool(), config: {} }}
						serializedPrinterConfiguration="config"
						error={errors?.fieldErrors.partFan?.join('\n')}
						label={isIndx ? 'CPAP blower header' : 'Part cooling fan'}
						query="partFanOptions"
						help={fanHelp}
						onSelect={(value) => setToolheadField('partFan', value)}
						value={toolhead.getPartFan()}
					/>
				</div>
				<div className={twMerge(isIndx && 'hidden')}>
					<DropdownWithPrinterQuery
						vars={{ toolOrAxis: toolhead.getTool(), config: {} }}
						serializedPrinterConfiguration="config"
						error={errors?.fieldErrors.hotendFan?.join('\n')}
						label="Hotend fan"
						query="hotendFanOptions"
						help={fanHelp}
						onSelect={(value) => setToolheadField('hotendFan', value)}
						value={toolhead.getHotendFan()}
					/>
				</div>
			</CardContent>
			<CardContent className="border-b border-border">
				<CardTitle className="text-base font-medium">Accelerometers</CardTitle>
				<CardDescription className="text-sm text-zinc-500 dark:text-zinc-400">
					You can use the same accelerometer for both axes. If you don't plan on using an accelerometer, you can skip
					this and come back later if you change your mind.
				</CardDescription>
			</CardContent>
			<CardContent className="grid grid-cols-1 gap-4 @sm:grid-cols-2">
				<div>
					<DropdownWithPrinterQuery
						vars={{ toolOrAxis: toolhead.getTool(), config: {} }}
						serializedPrinterConfiguration="config"
						label="X axis accelerometer"
						error={errors?.fieldErrors.xAccelerometer?.join('\n')}
						query="xAccelerometerOptions"
						onSelect={(value) => setToolheadField('xAccelerometer', value)}
						value={toolhead.getXAccelerometer()}
						sort={false}
					/>
				</div>
				<div>
					<DropdownWithPrinterQuery
						vars={{ toolOrAxis: toolhead.getTool(), config: {} }}
						serializedPrinterConfiguration="config"
						label="Y axis accelerometer"
						error={errors?.fieldErrors.yAccelerometer?.join('\n')}
						query="yAccelerometerOptions"
						onSelect={(value) => setToolheadField('yAccelerometer', value)}
						value={toolhead.getYAccelerometer()}
						sort={false}
					/>
				</div>
			</CardContent>
		</Card>
	);
};
