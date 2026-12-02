import type { ProfileKind, VitalStatus } from './types'

export type MetricSpec = {
  key: string
  label: string
  shortLabel: string
  unit: string
  kinds: ProfileKind[]
  wearableCapable: 'band' | 'ble_medical' | 'lab_only'
  wearableHint: string
  normalMin: number
  normalMax: number
  criticalLow?: number
  criticalHigh?: number
  step: number
  placeholder: string
}

export const METRIC_SPECS: MetricSpec[] = [
  // Pet & Human Weight
  {
    key: 'weight_cat',
    label: '体重（猫）',
    shortLabel: '体重',
    unit: 'kg',
    kinds: ['pet_cat'],
    wearableCapable: 'ble_medical',
    wearableHint: '支持蓝牙宠物体重秤直连，或家庭体脂秤差值录入（90天下降 >8% 需警惕）',
    normalMin: 3.0,
    normalMax: 6.5,
    criticalLow: 2.2,
    criticalHigh: 8.5,
    step: 0.05,
    placeholder: '如 4.35',
  },
  {
    key: 'weight_dog',
    label: '体重（犬）',
    shortLabel: '体重',
    unit: 'kg',
    kinds: ['pet_dog'],
    wearableCapable: 'ble_medical',
    wearableHint: '支持蓝牙体重秤直连同步',
    normalMin: 4.0,
    normalMax: 32.0,
    criticalLow: 2.0,
    criticalHigh: 45.0,
    step: 0.1,
    placeholder: '如 11.4',
  },
  {
    key: 'weight_human',
    label: '体重',
    shortLabel: '体重',
    unit: 'kg',
    kinds: ['senior', 'family'],
    wearableCapable: 'ble_medical',
    wearableHint: '支持 Apple Health / Health Connect / 标准蓝牙体重秤（0x181D）自动同步',
    normalMin: 45,
    normalMax: 80,
    criticalLow: 38,
    criticalHigh: 105,
    step: 0.1,
    placeholder: '如 58.6',
  },
  // Pet Blood Chemistry (Lab Only — honestly labeled!)
  {
    key: 'crea_pet',
    label: '肌酐 CREA',
    shortLabel: '肌酐',
    unit: 'μmol/L',
    kinds: ['pet_cat', 'pet_dog'],
    wearableCapable: 'lab_only',
    wearableHint: '需宠物医院生化抽血化验单录入（任何手环均无法无创测肌酐）',
    normalMin: 50,
    normalMax: 160,
    criticalHigh: 250,
    step: 1,
    placeholder: '如 178',
  },
  {
    key: 'bun_pet',
    label: '尿素氮 BUN',
    shortLabel: '尿素氮',
    unit: 'mmol/L',
    kinds: ['pet_cat', 'pet_dog'],
    wearableCapable: 'lab_only',
    wearableHint: '需宠物医院生化抽血化验单录入',
    normalMin: 3.6,
    normalMax: 11.8,
    criticalHigh: 18.0,
    step: 0.1,
    placeholder: '如 12.6',
  },
  {
    key: 'sdma_pet',
    label: '对称二甲基精氨酸 SDMA',
    shortLabel: 'SDMA',
    unit: 'μg/dL',
    kinds: ['pet_cat', 'pet_dog'],
    wearableCapable: 'lab_only',
    wearableHint: '早期肾功能敏感指标，需宠物医院化验单录入（>14 提示关注）',
    normalMin: 1,
    normalMax: 14,
    criticalHigh: 20,
    step: 1,
    placeholder: '如 15',
  },
  {
    key: 'alt_pet',
    label: '谷丙转氨酶 ALT',
    shortLabel: 'ALT 肝酶',
    unit: 'U/L',
    kinds: ['pet_cat', 'pet_dog'],
    wearableCapable: 'lab_only',
    wearableHint: '肝功能指标，需医院化验单录入',
    normalMin: 12,
    normalMax: 110,
    criticalHigh: 220,
    step: 1,
    placeholder: '如 84',
  },
  // Human Blood Pressure, Glucose, Heart Rate, SpO2, Temp
  {
    key: 'bp_sys',
    label: '收缩压（高压）',
    shortLabel: '收缩压',
    unit: 'mmHg',
    kinds: ['senior', 'family'],
    wearableCapable: 'ble_medical',
    wearableHint: '支持标准蓝牙血压计（0x1810）、华为 Watch D 气囊表或 Apple Health / Health Connect 同步',
    normalMin: 90,
    normalMax: 135,
    criticalLow: 80,
    criticalHigh: 160,
    step: 1,
    placeholder: '如 138',
  },
  {
    key: 'bp_dia',
    label: '舒张压（低压）',
    shortLabel: '舒张压',
    unit: 'mmHg',
    kinds: ['senior', 'family'],
    wearableCapable: 'ble_medical',
    wearableHint: '支持标准蓝牙血压计（0x1810）或系统健康中枢同步',
    normalMin: 60,
    normalMax: 85,
    criticalLow: 50,
    criticalHigh: 100,
    step: 1,
    placeholder: '如 86',
  },
  {
    key: 'glucose_fasting',
    label: '空腹血糖',
    shortLabel: '空腹血糖',
    unit: 'mmol/L',
    kinds: ['senior', 'family'],
    wearableCapable: 'ble_medical',
    wearableHint: '支持 CGM 动态血糖仪 / 标准蓝牙血糖仪（0x1808）或 Apple Health 同步（普通光电手环不可测）',
    normalMin: 3.9,
    normalMax: 6.1,
    criticalLow: 3.3,
    criticalHigh: 11.1,
    step: 0.1,
    placeholder: '如 6.8',
  },
  {
    key: 'glucose_post',
    label: '餐后2小时血糖',
    shortLabel: '餐后血糖',
    unit: 'mmol/L',
    kinds: ['senior', 'family'],
    wearableCapable: 'ble_medical',
    wearableHint: '支持 CGM 动态血糖仪 / 蓝牙血糖仪同步',
    normalMin: 4.4,
    normalMax: 7.8,
    criticalLow: 3.5,
    criticalHigh: 13.9,
    step: 0.1,
    placeholder: '如 8.9',
  },
  {
    key: 'heart_rate',
    label: '静息心率',
    shortLabel: '心率',
    unit: 'bpm',
    kinds: ['senior', 'family'],
    wearableCapable: 'band',
    wearableHint: '主流手环/手表均可自动同步（Apple Watch / 小米 / 华为 / BLE 0x180D 心率带）',
    normalMin: 55,
    normalMax: 100,
    criticalLow: 45,
    criticalHigh: 125,
    step: 1,
    placeholder: '如 74',
  },
  {
    key: 'spo2',
    label: '血氧饱和度 SpO2',
    shortLabel: '血氧',
    unit: '%',
    kinds: ['senior', 'family'],
    wearableCapable: 'band',
    wearableHint: '主流智能手环 / 血氧仪通过 Apple Health / Health Connect 同步',
    normalMin: 95,
    normalMax: 100,
    criticalLow: 90,
    step: 1,
    placeholder: '如 97',
  },
  {
    key: 'crea_human',
    label: '血肌酐（成人）',
    shortLabel: '血肌酐',
    unit: 'μmol/L',
    kinds: ['senior', 'family'],
    wearableCapable: 'lab_only',
    wearableHint: '需医院体检报告抽血数据录入（任何手环无法测肌酐）',
    normalMin: 44,
    normalMax: 106,
    criticalHigh: 150,
    step: 1,
    placeholder: '如 92',
  },
  {
    key: 'temp_body',
    label: '体温',
    shortLabel: '体温',
    unit: '°C',
    kinds: ['senior', 'family', 'pet_cat', 'pet_dog'],
    wearableCapable: 'ble_medical',
    wearableHint: '人正常 36.0-37.3°C；猫狗正常偏高（38.0-39.2°C）',
    normalMin: 36.0,
    normalMax: 37.3,
    criticalLow: 35.0,
    criticalHigh: 39.0,
    step: 0.1,
    placeholder: '如 36.6',
  },
]

export const METRIC_MAP: Record<string, MetricSpec> = Object.fromEntries(
  METRIC_SPECS.map(spec => [spec.key, spec]),
)

export function getMetricsForKind(kind: ProfileKind): MetricSpec[] {
  return METRIC_SPECS.filter(m => m.kinds.includes(kind))
}

export function evaluateVitalStatus(
  metricKey: string,
  value: number,
  profileKind?: ProfileKind,
): VitalStatus {
  if (metricKey === 'temp_body' && (profileKind === 'pet_cat' || profileKind === 'pet_dog')) {
    if (value < 37.2 || value >= 40.0) return 'critical'
    if (value < 38.0) return 'low'
    if (value > 39.2) return 'high'
    return 'normal'
  }
  const spec = METRIC_MAP[metricKey]
  if (!spec) return 'normal'
  if (spec.criticalHigh !== undefined && value >= spec.criticalHigh) return 'critical'
  if (spec.criticalLow !== undefined && value <= spec.criticalLow) return 'critical'
  if (value > spec.normalMax) return 'high'
  if (value < spec.normalMin) return 'low'
  return 'normal'
}

export function statusBadgeLabel(status: VitalStatus): string {
  switch (status) {
    case 'critical':
      return '危急预警'
    case 'high':
      return '偏高'
    case 'low':
      return '偏低'
    default:
      return '正常'
  }
}

export function kindLabel(kind: ProfileKind): string {
  switch (kind) {
    case 'pet_cat':
      return '猫咪'
    case 'pet_dog':
      return '狗狗'
    case 'senior':
      return '长辈/慢病'
    case 'family':
      return '家庭成员'
  }
}

export function sourceLabel(source: string): string {
  switch (source) {
    case 'apple_health':
      return 'Apple 健康 / Watch'
    case 'health_connect':
      return 'Android Health Connect'
    case 'ble_device':
      return '蓝牙医疗外设直连'
    case 'shortcuts_api':
      return 'iPhone 快捷指令同步'
    default:
      return '家人手动记录'
  }
}

export function slotDisplay(slot: string): { label: string; icon: string } {
  switch (slot) {
    case 'morning':
      return { label: '早间', icon: '🌅' }
    case 'noon':
      return { label: '午间', icon: '☀️' }
    case 'evening':
      return { label: '晚间', icon: '🌆' }
    case 'bedtime':
      return { label: '睡前', icon: '🌙' }
    default:
      return { label: '周期护理', icon: '📆' }
  }
}

export function categoryLabel(category: string): string {
  switch (category) {
    case 'medication':
      return '用药'
    case 'deworm':
      return '驱虫'
    case 'vaccine':
      return '疫苗'
    case 'measurement':
      return '监测'
    case 'recheck':
      return '复查'
    default:
      return '护理'
  }
}
