import { Capacitor, registerPlugin } from '@capacitor/core'
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics'
import { LocalNotifications } from '@capacitor/local-notifications'
import { BleClient } from '@capacitor-community/bluetooth-le'
import {
  BLE_CHARS,
  BLE_SERVICES,
  parseBloodPressureMeasurement,
  parseGlucoseMeasurement,
  parseHeartRateMeasurement,
  parseWeightMeasurement,
  type ParsedBleVital,
} from './bleParser'
import type { CareProfile, CareTask } from './types'

export type PermissionState = 'granted' | 'denied' | 'prompt' | 'web_fallback' | 'unsupported'

export type NativePermissionSnapshot = {
  platform: 'ios' | 'android' | 'web'
  isNative: boolean
  notifications: PermissionState
  exactAlarm: PermissionState
  healthHub: PermissionState
  healthHubName: string
  bluetooth: PermissionState
}

/**
 * Custom Native Plugin Interface implemented in:
 * - iOS: ios/App/App/HealthSyncPlugin.swift (Apple HealthKit HKHealthStore)
 * - Android: android/app/src/main/java/com/careloop/health/HealthSyncPlugin.java (Android Health Connect + Exact Alarm)
 */
interface HealthSyncPluginInterface {
  checkPermissions(): Promise<{
    healthHub: 'granted' | 'denied' | 'prompt' | 'unsupported'
    exactAlarm: 'granted' | 'denied' | 'prompt' | 'unsupported'
    healthHubName: string
  }>
  requestHealthPermissions(): Promise<{
    granted: boolean
    healthHub: 'granted' | 'denied' | 'prompt' | 'unsupported'
    message?: string
  }>
  readLatestVitals(): Promise<{
    deviceName: string
    source: 'apple_health' | 'health_connect'
    readings: Array<{
      metricKey: string
      value: number
      unit: string
      recordedAt: string
      note?: string
    }>
  }>
  openAlarmSettings(): Promise<{ opened: boolean }>
}

const HealthSync = registerPlugin<HealthSyncPluginInterface>('HealthSync')

export function getRuntimePlatform(): 'ios' | 'android' | 'web' {
  const p = Capacitor.getPlatform()
  if (p === 'ios' || p === 'android') return p
  return 'web'
}

export async function hapticTap(style: 'light' | 'medium' | 'success' | 'warning' = 'light') {
  if (!Capacitor.isNativePlatform()) return
  try {
    if (style === 'success') await Haptics.notification({ type: NotificationType.Success })
    else if (style === 'warning') await Haptics.notification({ type: NotificationType.Warning })
    else await Haptics.impact({ style: style === 'medium' ? ImpactStyle.Medium : ImpactStyle.Light })
  } catch {
    /* ignore */
  }
}

export async function inspectPermissions(): Promise<NativePermissionSnapshot> {
  const platform = getRuntimePlatform()
  const isNative = Capacitor.isNativePlatform()

  if (!isNative) {
    const webNotif: PermissionState =
      typeof Notification === 'undefined'
        ? 'unsupported'
        : Notification.permission === 'granted'
          ? 'granted'
          : Notification.permission === 'denied'
            ? 'denied'
            : 'prompt'
    const hasWebBle = typeof navigator !== 'undefined' && 'bluetooth' in navigator
    return {
      platform: 'web',
      isNative: false,
      notifications: webNotif,
      exactAlarm: 'web_fallback',
      healthHub: 'web_fallback',
      healthHubName: 'iOS 快捷指令 / 打包原生后接 HealthKit & Health Connect',
      bluetooth: hasWebBle ? 'prompt' : 'unsupported',
    }
  }

  let notifications: PermissionState = 'prompt'
  try {
    const notifPerm = await LocalNotifications.checkPermissions()
    notifications = notifPerm.display === 'granted' ? 'granted' : notifPerm.display === 'denied' ? 'denied' : 'prompt'
  } catch {
    notifications = 'prompt'
  }

  let healthHub: PermissionState = 'prompt'
  let exactAlarm: PermissionState = platform === 'ios' ? 'granted' : 'prompt'
  let healthHubName = platform === 'ios' ? 'Apple HealthKit（苹果健康）' : 'Android Health Connect（健康连接）'
  try {
    const res = await HealthSync.checkPermissions()
    healthHub = res.healthHub
    exactAlarm = res.exactAlarm
    healthHubName = res.healthHubName || healthHubName
  } catch {
    /* Native plugin fallback */
  }

  let bluetooth: PermissionState = 'prompt'
  try {
    const enabled = await BleClient.isEnabled()
    bluetooth = enabled ? 'granted' : 'prompt'
  } catch {
    bluetooth = 'prompt'
  }

  return {
    platform,
    isNative: true,
    notifications,
    exactAlarm,
    healthHub,
    healthHubName,
    bluetooth,
  }
}

export async function requestNotificationPermission(): Promise<{ ok: boolean; message: string }> {
  if (Capacitor.isNativePlatform()) {
    try {
      const res = await LocalNotifications.requestPermissions()
      if (res.display === 'granted') {
        await hapticTap('success')
        return { ok: true, message: '已获得系统通知权限！现在可同步所有用药提醒到手机原生锁屏闹钟。' }
      }
      return { ok: false, message: '通知权限被拒绝，请前往手机系统设置中开启 CareLoop 通知。' }
    } catch (e) {
      return { ok: false, message: `请求通知权限失败：${String(e)}` }
    }
  }
  if (typeof Notification === 'undefined') {
    return { ok: false, message: '当前浏览器不支持系统通知，请使用「.ics 系统日历订阅」实现原生锁屏响铃。' }
  }
  const result = await Notification.requestPermission()
  return result === 'granted'
    ? { ok: true, message: '已开启浏览器提醒（建议同时订阅 .ics 日历或安装原生 App 获得锁屏强提醒）。' }
    : { ok: false, message: '浏览器通知未授权，仍可使用 .ics 系统日历与 Webhook 告警。' }
}

export async function scheduleNativeMedAlarms(tasks: CareTask[], profiles: CareProfile[]): Promise<{ count: number; message: string }> {
  const profileMap = new Map(profiles.map(p => [p.id, p]))
  if (!Capacitor.isNativePlatform()) {
    return {
      count: tasks.length,
      message: `已为 ${tasks.length} 项任务生成动态 .ics 日历闹钟规则；打包安装 iOS/Android 原生 App 后将直接写入系统本地闹钟。`,
    }
  }

  const perm = await LocalNotifications.checkPermissions()
  if (perm.display !== 'granted') {
    const req = await LocalNotifications.requestPermissions()
    if (req.display !== 'granted') {
      return { count: 0, message: '未授予通知权限，无法写入手机原生吃药闹钟。' }
    }
  }

  try {
    const pending = await LocalNotifications.getPending()
    if (pending.notifications.length > 0) {
      await LocalNotifications.cancel({ notifications: pending.notifications })
    }
  } catch {
    /* ignore */
  }

  const notifications = tasks
    .filter(t => t.isActive)
    .map((task, idx) => {
      const p = profileMap.get(task.profileId)
      const who = p ? `${p.avatarEmoji} ${p.name}` : '家庭成员'
      const [hh, mm] = (task.dueTime || '08:00').split(':').map(n => Number(n) || 0)
      return {
        id: 1000 + idx,
        title: `💊 ${who} · ${task.title}`,
        body: `${task.dosage || '请按计划执行'} · 喂完后点此 1 秒打卡（含 ${task.guardHours}h 防重喂保护）`,
        schedule: {
          on: { hour: hh, minute: mm },
          allowWhileIdle: true,
          repeats: true,
        },
        extra: { taskId: task.id, profileId: task.profileId },
      }
    })

  if (notifications.length > 0) {
    await LocalNotifications.schedule({ notifications })
  }
  await hapticTap('success')
  return { count: notifications.length, message: `已将 ${notifications.length} 条用药提醒写入手机系统原生闹钟！` }
}

export async function requestHealthHubAccess(): Promise<{
  ok: boolean
  message: string
  readings?: Array<{ metricKey: string; value: number; unit: string; recordedAt: string; note?: string }>
  source?: 'apple_health' | 'health_connect'
  deviceName?: string
}> {
  if (!Capacitor.isNativePlatform()) {
    return {
      ok: false,
      message: '当前为网页预览模式：安装 iOS/Android 原生 App 后可直接唤起 Apple HealthKit / Android Health Connect 授权弹窗；网页端可使用下方的「蓝牙医疗外设直连」或「iPhone 快捷指令自动同步」。',
    }
  }
  try {
    const perm = await HealthSync.requestHealthPermissions()
    if (!perm.granted) {
      return { ok: false, message: perm.message || '未获得系统健康权限（你仍可正常手动记录或使用蓝牙直连）。' }
    }
    const synced = await HealthSync.readLatestVitals()
    await hapticTap('success')
    return {
      ok: true,
      message:
        synced.readings.length > 0
          ? `已从 ${synced.deviceName} 读取 ${synced.readings.length} 条最新体征数据！`
          : `已成功授权 ${synced.deviceName}，暂未读取到近 7 天新数据。`,
      readings: synced.readings,
      source: synced.source,
      deviceName: synced.deviceName,
    }
  } catch (e) {
    return { ok: false, message: `系统健康中枢调用异常：${String(e)}` }
  }
}

export async function openAndroidExactAlarmSettings(): Promise<boolean> {
  if (!Capacitor.isNativePlatform()) return false
  try {
    const res = await HealthSync.openAlarmSettings()
    return res.opened
  } catch {
    return false
  }
}

export type BleScanResult = {
  deviceName: string
  readings: ParsedBleVital[]
}

/**
 * Connect and read a single measurement from a standard Bluetooth SIG medical/wearable peripheral
 * Works both on Capacitor Native (iOS CoreBluetooth / Android BLE) and Desktop/Android Chrome (Web Bluetooth).
 */
export async function connectStandardBleDevice(
  deviceKind: 'bp' | 'hr' | 'weight' | 'glucose',
  profileKind: CareProfile['kind'],
): Promise<BleScanResult> {
  const serviceUuid =
    deviceKind === 'bp'
      ? BLE_SERVICES.BLOOD_PRESSURE
      : deviceKind === 'hr'
        ? BLE_SERVICES.HEART_RATE
        : deviceKind === 'weight'
          ? BLE_SERVICES.WEIGHT_SCALE
          : BLE_SERVICES.GLUCOSE

  const charUuid =
    deviceKind === 'bp'
      ? BLE_CHARS.BLOOD_PRESSURE_MEASUREMENT
      : deviceKind === 'hr'
        ? BLE_CHARS.HEART_RATE_MEASUREMENT
        : deviceKind === 'weight'
          ? BLE_CHARS.WEIGHT_MEASUREMENT
          : BLE_CHARS.GLUCOSE_MEASUREMENT

  const parseView = (dv: DataView): ParsedBleVital[] => {
    if (deviceKind === 'bp') return parseBloodPressureMeasurement(dv)
    if (deviceKind === 'hr') return parseHeartRateMeasurement(dv)
    if (deviceKind === 'weight') return parseWeightMeasurement(dv, profileKind === 'pet_cat' || profileKind === 'pet_dog', profileKind === 'pet_dog')
    return parseGlucoseMeasurement(dv)
  }

  // Path A: Native iOS / Android via @capacitor-community/bluetooth-le
  if (Capacitor.isNativePlatform()) {
    await BleClient.initialize({ androidNeverForLocation: true })
    const device = await BleClient.requestDevice({ services: [serviceUuid] })
    await BleClient.connect(device.deviceId)
    try {
      const readings = await new Promise<ParsedBleVital[]>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('等待设备发送测量数据超时（请触发设备测量）')), 15_000)
        void BleClient.startNotifications(device.deviceId, serviceUuid, charUuid, value => {
          const parsed = parseView(value)
          if (parsed.length > 0) {
            clearTimeout(timer)
            resolve(parsed)
          }
        }).catch(err => {
          clearTimeout(timer)
          reject(err)
        })
      })
      await BleClient.stopNotifications(device.deviceId, serviceUuid, charUuid).catch(() => {})
      await hapticTap('success')
      return { deviceName: device.name || '标准蓝牙健康设备', readings }
    } finally {
      await BleClient.disconnect(device.deviceId).catch(() => {})
    }
  }

  // Path B: Web Bluetooth API (Desktop / Android Chrome)
  const nav = navigator as Navigator & {
    bluetooth?: {
      requestDevice: (opts: { filters: Array<{ services: string[] }> }) => Promise<{
        name?: string
        gatt?: {
          connect: () => Promise<{
            disconnect: () => void
            getPrimaryService: (uuid: string) => Promise<{
              getCharacteristic: (uuid: string) => Promise<{
                startNotifications: () => Promise<void>
                stopNotifications: () => Promise<void>
                addEventListener: (ev: string, fn: (e: Event) => void) => void
              }>
            }>
          }>
        }
      }>
    }
  }
  if (!nav.bluetooth) {
    throw new Error('当前浏览器不支持 Web Bluetooth（请使用安卓/桌面 Chrome，或安装 CareLoop iOS/Android 原生 App，也可先点击下方「模拟设备实测同步」）。')
  }
  const device = await nav.bluetooth.requestDevice({ filters: [{ services: [serviceUuid] }] })
  const server = await device.gatt?.connect()
  if (!server) throw new Error('无法建立蓝牙 GATT 连接。')
  try {
    const service = await server.getPrimaryService(serviceUuid)
    const characteristic = await service.getCharacteristic(charUuid)
    const readings = await new Promise<ParsedBleVital[]>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('等待设备传输数值超时（请在设备上完成一次测量）')), 15_000)
      characteristic.addEventListener('characteristicvaluechanged', (ev: Event) => {
        const target = ev.target as { value?: DataView } | null
        if (!target?.value) return
        const parsed = parseView(target.value)
        if (parsed.length > 0) {
          clearTimeout(timer)
          resolve(parsed)
        }
      })
      void characteristic.startNotifications().catch(err => {
        clearTimeout(timer)
        reject(err)
      })
    })
    await characteristic.stopNotifications().catch(() => {})
    return { deviceName: device.name || 'Web BLE 医疗设备', readings }
  } finally {
    server.disconnect()
  }
}

/**
 * Generates realistic binary Bluetooth SIG GATT packets and decodes them through our REAL bleParser!
 * Lets users test abnormal red-flagging and wearable sync even without a physical monitor on hand.
 */
export function simulateWearablePacket(
  preset: 'watch_hr' | 'omron_bp_high' | 'scale_weight' | 'cgm_glucose_high',
  profileKind: CareProfile['kind'],
): { deviceName: string; source: 'ble_device' | 'apple_health'; readings: ParsedBleVital[]; packetHex: string } {
  if (preset === 'watch_hr') {
    const buf = new ArrayBuffer(2)
    const dv = new DataView(buf)
    dv.setUint8(0, 0x00) // 8-bit HR format
    dv.setUint8(1, 108) // Slightly elevated resting HR (>100 -> high!)
    return {
      deviceName: 'Apple Watch / 智能手环 (BLE 0x180D)',
      source: 'apple_health',
      readings: parseHeartRateMeasurement(dv),
      packetHex: '00 6C',
    }
  }
  if (preset === 'omron_bp_high') {
    // IEEE-11073 SFLOAT: exponent=0, mantissa=162 (0x00A2), 96 (0x0060), MAP=118 (0x0076), pulse=84 (0x0054)
    const buf = new ArrayBuffer(9)
    const dv = new DataView(buf)
    dv.setUint8(0, 0x04) // mmHg + pulse rate present
    dv.setUint16(1, 162, true) // Critical high systolic >= 160!
    dv.setUint16(3, 96, true) // High diastolic
    dv.setUint16(5, 118, true) // MAP
    dv.setUint16(7, 84, true) // Pulse
    return {
      deviceName: '欧姆龙蓝牙血压计 HEM-7156T (BLE 0x1810)',
      source: 'ble_device',
      readings: parseBloodPressureMeasurement(dv),
      packetHex: '04 A2 00 60 00 76 00 54 00',
    }
  }
  if (preset === 'scale_weight') {
    const buf = new ArrayBuffer(3)
    const dv = new DataView(buf)
    dv.setUint8(0, 0x00) // SI kg, resolution 0.005 kg
    const targetKg = profileKind === 'pet_cat' ? 4.05 : profileKind === 'pet_dog' ? 11.6 : 58.2
    dv.setUint16(1, Math.round(targetKg / 0.005), true)
    return {
      deviceName: '蓝牙体脂秤 (BLE 0x181D)',
      source: 'ble_device',
      readings: parseWeightMeasurement(dv, profileKind === 'pet_cat' || profileKind === 'pet_dog', profileKind === 'pet_dog'),
      packetHex: `00 ${Math.round(targetKg / 0.005).toString(16).padStart(4, '0').toUpperCase()}`,
    }
  }
  // CGM / Bluetooth Glucose Monitor: 7.4 mmol/L -> 0.0074 mol/L = 74 * 10^-4 -> exp=-4 (0xC), mantissa=74 (0x04A) -> 0xC04A
  const buf = new ArrayBuffer(12)
  const dv = new DataView(buf)
  dv.setUint8(0, 0x06) // Concentration present (bit 1) + mol/L units (bit 2)
  dv.setUint16(10, 0xc04a, true) // 7.4 mmol/L (high fasting!)
  return {
    deviceName: '硅基动感 CGM / 蓝牙血糖仪 (BLE 0x1808)',
    source: 'ble_device',
    readings: parseGlucoseMeasurement(dv),
    packetHex: '06 00 ... 4A C0',
  }
}
