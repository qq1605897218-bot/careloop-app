/**
 * Standard Bluetooth SIG GATT Medical & Wearable Binary Parsers
 * Supports:
 * - 0x180D / 0x2A37 Heart Rate Measurement
 * - 0x1810 / 0x2A35 Blood Pressure Measurement (IEEE-11073 16-bit SFLOAT)
 * - 0x181D / 0x2A9D Weight Scale Measurement
 * - 0x1808 / 0x2A18 Glucose Measurement (IEEE-11073 16-bit SFLOAT)
 */

export const BLE_SERVICES = {
  HEART_RATE: '0000180d-0000-1000-8000-00805f9b34fb',
  BLOOD_PRESSURE: '00001810-0000-1000-8000-00805f9b34fb',
  WEIGHT_SCALE: '0000181d-0000-1000-8000-00805f9b34fb',
  GLUCOSE: '00001808-0000-1000-8000-00805f9b34fb',
} as const

export const BLE_CHARS = {
  HEART_RATE_MEASUREMENT: '00002a37-0000-1000-8000-00805f9b34fb',
  BLOOD_PRESSURE_MEASUREMENT: '00002a35-0000-1000-8000-00805f9b34fb',
  WEIGHT_MEASUREMENT: '00002a9d-0000-1000-8000-00805f9b34fb',
  GLUCOSE_MEASUREMENT: '00002a18-0000-1000-8000-00805f9b34fb',
} as const

export type ParsedBleVital = {
  metricKey: string
  value: number
  unit: string
  note?: string
}

/** Decode IEEE-11073 16-bit SFLOAT used by Blood Pressure & Glucose GATT specs */
export function decodeSfloat16(raw: number): number {
  let mantissa = raw & 0x0fff
  if (mantissa >= 0x0800) mantissa -= 0x1000
  let exponent = (raw >> 12) & 0x0f
  if (exponent >= 0x08) exponent -= 0x10
  return Number((mantissa * Math.pow(10, exponent)).toFixed(2))
}

export function parseHeartRateMeasurement(dv: DataView): ParsedBleVital[] {
  if (dv.byteLength < 2) return []
  const flags = dv.getUint8(0)
  const is16Bit = (flags & 0x01) !== 0
  const bpm = is16Bit && dv.byteLength >= 3 ? dv.getUint16(1, true) : dv.getUint8(1)
  return [{ metricKey: 'heart_rate', value: bpm, unit: 'bpm' }]
}

export function parseBloodPressureMeasurement(dv: DataView): ParsedBleVital[] {
  if (dv.byteLength < 7) return []
  const flags = dv.getUint8(0)
  const isKpa = (flags & 0x01) !== 0
  const factor = isKpa ? 7.50062 : 1
  const systolic = Math.round(decodeSfloat16(dv.getUint16(1, true)) * factor)
  const diastolic = Math.round(decodeSfloat16(dv.getUint16(3, true)) * factor)
  const results: ParsedBleVital[] = [
    { metricKey: 'bp_sys', value: systolic, unit: 'mmHg' },
    { metricKey: 'bp_dia', value: diastolic, unit: 'mmHg' },
  ]
  let offset = 7
  if ((flags & 0x02) !== 0) offset += 7 // Timestamp present
  if ((flags & 0x04) !== 0 && dv.byteLength >= offset + 2) {
    const pulse = Math.round(decodeSfloat16(dv.getUint16(offset, true)))
    if (pulse > 20 && pulse < 240) {
      results.push({ metricKey: 'heart_rate', value: pulse, unit: 'bpm', note: '血压计同步脉率' })
    }
  }
  return results
}

export function parseWeightMeasurement(dv: DataView, isPet = false, isDog = false): ParsedBleVital[] {
  if (dv.byteLength < 3) return []
  const flags = dv.getUint8(0)
  const isImperial = (flags & 0x01) !== 0
  const raw = dv.getUint16(1, true)
  const kg = isImperial ? Number((raw * 0.01 * 0.453592).toFixed(2)) : Number((raw * 0.005).toFixed(2))
  const metricKey = isPet ? (isDog ? 'weight_dog' : 'weight_cat') : 'weight_human'
  return [{ metricKey, value: kg, unit: 'kg' }]
}

export function parseGlucoseMeasurement(dv: DataView): ParsedBleVital[] {
  if (dv.byteLength < 12) return []
  const flags = dv.getUint8(0)
  let offset = 10 // flags(1) + seq(2) + baseTime(7)
  if ((flags & 0x01) !== 0) offset += 2 // time offset
  if ((flags & 0x02) === 0 || dv.byteLength < offset + 2) return []
  const rawConc = dv.getUint16(offset, true)
  const isMmolPerL = (flags & 0x04) !== 0
  const decoded = decodeSfloat16(rawConc)
  // GATT kg/L -> mg/dL -> mmol/L, or mol/L -> mmol/L
  const mmol = isMmolPerL
    ? Number((decoded * 1000).toFixed(1))
    : Number(((decoded * 100000) / 18.0182).toFixed(1))
  return [{ metricKey: 'glucose_fasting', value: mmol, unit: 'mmol/L' }]
}
