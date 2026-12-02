import { useEffect, useState } from 'react'
import {
  Activity,
  BellRing,
  Bluetooth,
  CalendarClock,
  CheckCircle2,
  Copy,
  Key,
  Send,
  ShieldAlert,
  Smartphone,
  Sparkles,
  Trash2,
  Watch,
} from 'lucide-react'
import { api, ApiError } from '../api'
import { METRIC_MAP, statusBadgeLabel } from '../clinicalRules'
import {
  connectStandardBleDevice,
  inspectPermissions,
  openAndroidExactAlarmSettings,
  requestHealthHubAccess,
  requestNotificationPermission,
  scheduleNativeMedAlarms,
  simulateWearablePacket,
  type NativePermissionSnapshot,
} from '../nativeBridge'
import type { CareProfile, CareTask, DeviceTokenInfo, HouseholdInfo, WebhookPlatform, WorkspacePayload } from '../types'

type Props = {
  household: HouseholdInfo
  profiles: CareProfile[]
  activeProfile: CareProfile | null
  tasks: CareTask[]
  deviceTokens: DeviceTokenInfo[]
  onWorkspace: (ws: WorkspacePayload) => void
  onNotify: (msg: string) => void
}

function permText(state: string): { label: string; cls: string } {
  if (state === 'granted') return { label: '已授权', cls: 'is-normal' }
  if (state === 'denied') return { label: '已拒绝', cls: 'is-critical' }
  if (state === 'web_fallback') return { label: '网页兼容模式', cls: 'is-high' }
  if (state === 'unsupported') return { label: '当前浏览器不支持', cls: 'is-muted' }
  return { label: '待授权', cls: 'is-high' }
}

export function DevicesTab({
  household,
  profiles,
  activeProfile,
  tasks,
  deviceTokens,
  onWorkspace,
  onNotify,
}: Props) {
  const [perms, setPerms] = useState<NativePermissionSnapshot | null>(null)
  const [busy, setBusy] = useState<string>('')
  const [lastBleHex, setLastBleHex] = useState<string>('')

  // Webhook / Overdue Cron Settings
  const [overdueMins, setOverdueMins] = useState(household.overdueMinutes)
  const [webhookPlatform, setWebhookPlatform] = useState<WebhookPlatform>(household.webhookPlatform)
  const [webhookUrl, setWebhookUrl] = useState(household.webhookUrl)
  const [webhookEnabled, setWebhookEnabled] = useState(household.webhookEnabled)

  // Personal Device Token (iPhone Shortcuts / Apple Health)
  const [newTokenLabel, setNewTokenLabel] = useState('iPhone 快捷指令 · 苹果健康自动同步')
  const [revealedToken, setRevealedToken] = useState('')

  useEffect(() => {
    void inspectPermissions().then(setPerms)
  }, [])

  useEffect(() => {
    setOverdueMins(household.overdueMinutes)
    setWebhookPlatform(household.webhookPlatform)
    setWebhookUrl(household.webhookUrl)
    setWebhookEnabled(household.webhookEnabled)
  }, [household])

  const targetProfile =
    activeProfile || profiles.find(p => p.kind === 'senior' || p.kind === 'family') || profiles[0] || null

  const refreshPerms = async () => {
    setPerms(await inspectPermissions())
  }

  const handleNotifAuthAndSync = async () => {
    setBusy('notif')
    try {
      const auth = await requestNotificationPermission()
      if (auth.ok) {
        const res = await scheduleNativeMedAlarms(tasks, profiles)
        onNotify(res.message)
      } else {
        onNotify(auth.message)
      }
      await refreshPerms()
    } finally {
      setBusy('')
    }
  }

  const handleHealthHubSync = async () => {
    setBusy('health')
    try {
      const res = await requestHealthHubAccess()
      if (res.ok && res.readings && res.readings.length > 0 && targetProfile) {
        let lastWs: WorkspacePayload | null = null
        for (const r of res.readings) {
          const saved = await api.recordVital({
            profileId: targetProfile.id,
            metricKey: r.metricKey,
            value: r.value,
            unit: r.unit,
            source: res.source || 'apple_health',
            deviceName: res.deviceName || '系统健康中枢',
            note: r.note || '系统健康中枢自动拉取',
            recordedAt: r.recordedAt,
          })
          lastWs = saved.workspace
        }
        if (lastWs) onWorkspace(lastWs)
      }
      onNotify(res.message)
      await refreshPerms()
    } finally {
      setBusy('')
    }
  }

  const handleRealBleConnect = async (kind: 'bp' | 'hr' | 'weight' | 'glucose') => {
    if (!targetProfile) return
    setBusy(`ble_${kind}`)
    try {
      const result = await connectStandardBleDevice(kind, targetProfile.kind)
      let lastWs: WorkspacePayload | null = null
      const summaryParts: string[] = []
      for (const r of result.readings) {
        const saved = await api.recordVital({
          profileId: targetProfile.id,
          metricKey: r.metricKey,
          value: r.value,
          unit: r.unit,
          source: 'ble_device',
          deviceName: result.deviceName,
          note: r.note || '标准 BLE GATT 直连同步',
        })
        lastWs = saved.workspace
        const label = METRIC_MAP[r.metricKey]?.shortLabel || r.metricKey
        summaryParts.push(`${label} ${r.value}${r.unit} (${statusBadgeLabel(saved.status as 'normal' | 'low' | 'high' | 'critical')})`)
      }
      if (lastWs) onWorkspace(lastWs)
      onNotify(`已从「${result.deviceName}」写入 ${targetProfile.name}：${summaryParts.join('，')}`)
      await refreshPerms()
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '蓝牙连接取消或失败。')
    } finally {
      setBusy('')
    }
  }

  const handleSimulateBle = async (preset: 'watch_hr' | 'omron_bp_high' | 'scale_weight' | 'cgm_glucose_high') => {
    if (!targetProfile) return
    setBusy(`sim_${preset}`)
    try {
      const sim = simulateWearablePacket(preset, targetProfile.kind)
      setLastBleHex(`${sim.deviceName} · GATT Hex: ${sim.packetHex}`)
      let lastWs: WorkspacePayload | null = null
      const summaryParts: string[] = []
      for (const r of sim.readings) {
        const saved = await api.recordVital({
          profileId: targetProfile.id,
          metricKey: r.metricKey,
          value: r.value,
          unit: r.unit,
          source: sim.source,
          deviceName: sim.deviceName,
          note: r.note || `GATT 报文解析 (${sim.packetHex})`,
        })
        lastWs = saved.workspace
        const label = METRIC_MAP[r.metricKey]?.shortLabel || r.metricKey
        summaryParts.push(`${label} ${r.value}${r.unit}[${statusBadgeLabel(saved.status as 'normal' | 'low' | 'high' | 'critical')}]`)
      }
      if (lastWs) onWorkspace(lastWs)
      onNotify(`已同步至 ${targetProfile.name}：${summaryParts.join(' · ')}（可切到「指标」页查看异常标红）`)
    } catch (err) {
      onNotify(err instanceof ApiError ? err.message : '同步写入失败')
    } finally {
      setBusy('')
    }
  }

  const handleSaveWebhook = async () => {
    setBusy('webhook')
    try {
      const ws = await api.updateHouseholdSettings({
        overdueMinutes: overdueMins,
        webhookPlatform,
        webhookUrl,
        webhookEnabled,
      })
      onWorkspace(ws)
      onNotify('超时家人兜底告警配置已保存到云端 Cron 引擎！')
    } catch (err) {
      onNotify(err instanceof ApiError ? err.message : '保存失败')
    } finally {
      setBusy('')
    }
  }

  const handleTestWebhook = async () => {
    setBusy('webhook_test')
    try {
      const res = await api.testWebhook()
      onNotify(res.ok ? '测试告警已发出，请查看飞书/钉钉/企业微信/Bark！' : `推送返回状态 ${res.httpStatus}`)
    } catch (err) {
      onNotify(err instanceof ApiError ? err.message : '测试推送失败，请先保存有效 HTTPS 地址')
    } finally {
      setBusy('')
    }
  }

  const handleCreateDeviceToken = async () => {
    setBusy('token')
    try {
      const res = await api.createDeviceToken(newTokenLabel)
      setRevealedToken(res.rawToken)
      onWorkspace(res.workspace)
      onNotify('个人设备同步密钥已生成，请立即复制（仅明文展示一次）')
    } catch (err) {
      onNotify(err instanceof ApiError ? err.message : '生成密钥失败')
    } finally {
      setBusy('')
    }
  }

  const copyText = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text)
      onNotify(`已复制${label}`)
    } catch {
      onNotify(`请手动复制：${text}`)
    }
  }

  return (
    <div className="cl-stack">
      {/* 1. Native iOS / Android Permission Center */}
      <section className="cl-card">
        <div className="cl-section-head">
          <div>
            <h2>iOS / Android 系统权限中心</h2>
            <p>
              当前运行环境：
              <strong>
                {perms?.platform === 'ios'
                  ? 'iOS 原生 App'
                  : perms?.platform === 'android'
                    ? 'Android 原生 App'
                    : '移动 Web / 桌面预览（支持 Capacitor 打包原生）'}
              </strong>
            </p>
          </div>
          <Smartphone size={20} className="cl-accent-icon" />
        </div>

        <div className="cl-perm-list">
          <div className="cl-perm-row">
            <div>
              <strong>🔔 系统锁屏通知 & 精确吃药闹钟</strong>
              <small>iOS Time-Sensitive 通知 / Android SCHEDULE_EXACT_ALARM</small>
            </div>
            <span className={`cl-status-pill ${permText(perms?.notifications || 'prompt').cls}`}>
              {permText(perms?.notifications || 'prompt').label}
            </span>
          </div>

          <div className="cl-perm-row">
            <div>
              <strong>❤️ 系统健康数据中枢授权</strong>
              <small>{perms?.healthHubName || 'Apple HealthKit / Android Health Connect'}</small>
            </div>
            <span className={`cl-status-pill ${permText(perms?.healthHub || 'prompt').cls}`}>
              {permText(perms?.healthHub || 'prompt').label}
            </span>
          </div>

          <div className="cl-perm-row">
            <div>
              <strong>📶 蓝牙健康外设扫描与读取</strong>
              <small>iOS CoreBluetooth / Android BLUETOOTH_SCAN & CONNECT</small>
            </div>
            <span className={`cl-status-pill ${permText(perms?.bluetooth || 'prompt').cls}`}>
              {permText(perms?.bluetooth || 'prompt').label}
            </span>
          </div>
        </div>

        <div className="cl-btn-row">
          <button type="button" className="cl-btn primary" onClick={handleNotifAuthAndSync} disabled={busy === 'notif'}>
            <BellRing size={15} /> {busy === 'notif' ? '写入中…' : '授权并同步原生闹钟'}
          </button>
          <button type="button" className="cl-btn" onClick={handleHealthHubSync} disabled={busy === 'health'}>
            <Watch size={15} /> {busy === 'health' ? '读取中…' : '同步苹果健康 / Health Connect'}
          </button>
        </div>

        {perms?.platform === 'android' && (
          <button
            type="button"
            className="cl-btn ghost full"
            style={{ marginTop: 8 }}
            onClick={() => void openAndroidExactAlarmSettings()}
          >
            打开安卓「精确闹钟 & 电池防杀后台」系统设置
          </button>
        )}

        <div className="cl-compliance-note">
          <ShieldAlert size={14} />
          <span>
            <strong>权限与医疗合规声明</strong>：所有手机权限均按需申请；即使拒绝健康/蓝牙权限，你仍可正常手动记录。数据同步结果仅作家庭照护参考，不替代医院诊断。
          </span>
        </div>
      </section>

      {/* 2. Wearable & Bluetooth Medical Devices */}
      <section className="cl-card">
        <div className="cl-section-head">
          <div>
            <h2>手环与蓝牙医疗外设直连</h2>
            <p>
              当前同步目标：<strong>{targetProfile ? `${targetProfile.avatarEmoji} ${targetProfile.name}` : '未选择'}</strong>
            </p>
          </div>
          <Bluetooth size={20} className="cl-accent-icon" />
        </div>

        <div className="cl-truth-grid">
          <div className="cl-truth-pill is-ok">
            <strong>手环/手表可测</strong>
            <span>心率 · 血氧 · 气囊表血压</span>
          </div>
          <div className="cl-truth-pill is-warn">
            <strong>需专用蓝牙设备</strong>
            <span>血压计 · 体脂秤 · CGM血糖</span>
          </div>
          <div className="cl-truth-pill is-lab">
            <strong>仅医院抽血化验</strong>
            <span>肌酐 CREA · BUN · SDMA</span>
          </div>
        </div>

        <div className="cl-ble-grid">
          <button type="button" className="cl-ble-btn" onClick={() => handleRealBleConnect('bp')} disabled={Boolean(busy)}>
            <Activity size={17} />
            <strong>蓝牙血压计</strong>
            <small>GATT 0x1810</small>
          </button>
          <button type="button" className="cl-ble-btn" onClick={() => handleRealBleConnect('hr')} disabled={Boolean(busy)}>
            <Watch size={17} />
            <strong>心率手环/带</strong>
            <small>GATT 0x180D</small>
          </button>
          <button type="button" className="cl-ble-btn" onClick={() => handleRealBleConnect('weight')} disabled={Boolean(busy)}>
            <Smartphone size={17} />
            <strong>蓝牙体重秤</strong>
            <small>GATT 0x181D</small>
          </button>
          <button type="button" className="cl-ble-btn" onClick={() => handleRealBleConnect('glucose')} disabled={Boolean(busy)}>
            <Sparkles size={17} />
            <strong>蓝牙血糖仪</strong>
            <small>GATT 0x1808</small>
          </button>
        </div>

        <div className="cl-sim-box">
          <div className="cl-sim-title">无硬件也能实测：模拟真实蓝牙 GATT 二进制报文 → 自动异常标红</div>
          <div className="cl-sim-chips">
            <button type="button" onClick={() => handleSimulateBle('omron_bp_high')} disabled={Boolean(busy)}>
              🚨 血压计 162/96 (危急标红)
            </button>
            <button type="button" onClick={() => handleSimulateBle('watch_hr')} disabled={Boolean(busy)}>
              ⌚ 手环心率 108 bpm (偏高)
            </button>
            <button type="button" onClick={() => handleSimulateBle('cgm_glucose_high')} disabled={Boolean(busy)}>
              🩸 CGM 血糖 7.4 (偏高)
            </button>
            <button type="button" onClick={() => handleSimulateBle('scale_weight')} disabled={Boolean(busy)}>
              ⚖️ 体脂秤同步体重
            </button>
          </div>
          {lastBleHex && <code className="cl-hex-trace">{lastBleHex}</code>}
        </div>
      </section>

      {/* 3. Anti-Forget Engine: Native Calendar (.ics) + Cloudflare Cron Overdue Escalation */}
      <section className="cl-card">
        <div className="cl-section-head">
          <div>
            <h2>不点开手机也不会忘：双保险强提醒</h2>
            <p>原生系统日历锁屏闹钟 + 服务端每 15 分钟自动巡检超时兜底</p>
          </div>
          <CalendarClock size={20} className="cl-accent-icon" />
        </div>

        <div className="cl-subcard">
          <strong>① 动态系统日历订阅（iPhone / 安卓锁屏原生响铃）</strong>
          <p className="cl-muted">
            在手机「日历 → 添加订阅日历」粘贴下方专属链接。之后你在本 App 里修改任何吃药、驱虫、复查时间，全家手机系统闹钟自动同步更新！
          </p>
          <div className="cl-copy-row">
            <input type="text" readOnly value={household.calendarUrl} />
            <button type="button" className="cl-btn compact primary" onClick={() => copyText(household.calendarUrl, '动态日历 .ics 链接')}>
              <Copy size={14} /> 复制
            </button>
          </div>
        </div>

        <div className="cl-subcard">
          <div className="cl-row-between">
            <strong>② 超时未打卡 · 服务端自动通知全家人</strong>
            <label className="cl-toggle">
              <input type="checkbox" checked={webhookEnabled} onChange={e => setWebhookEnabled(e.target.checked)} />
              <span>{webhookEnabled ? '已启用' : '未启用'}</span>
            </label>
          </div>
          <p className="cl-muted">
            Cloudflare Workers Cron 后台每 15 分钟巡检：若用药超时未打卡或设备同步到危急血压/血糖，自动推送到家庭群或家人手机 Bark！
          </p>

          <div className="cl-form-grid2">
            <label className="cl-field">
              <span>超时阈值（分钟）</span>
              <input
                type="number"
                min={10}
                max={240}
                value={overdueMins}
                onChange={e => setOverdueMins(Number(e.target.value) || 30)}
              />
            </label>
            <label className="cl-field">
              <span>推送渠道</span>
              <select value={webhookPlatform} onChange={e => setWebhookPlatform(e.target.value as WebhookPlatform)}>
                <option value="bark">iOS Bark 强提醒</option>
                <option value="feishu">飞书群机器人</option>
                <option value="dingtalk">钉钉群机器人</option>
                <option value="wecom">企业微信群机器人</option>
                <option value="generic">通用 Webhook JSON</option>
              </select>
            </label>
          </div>

          <label className="cl-field">
            <span>Webhook HTTPS 推送地址</span>
            <input
              type="url"
              placeholder="如 https://api.day.app/你的BarkKey 或飞书/企微机器人 URL"
              value={webhookUrl}
              onChange={e => setWebhookUrl(e.target.value)}
            />
          </label>

          <div className="cl-btn-row">
            <button type="button" className="cl-btn primary" onClick={handleSaveWebhook} disabled={busy === 'webhook'}>
              <CheckCircle2 size={15} /> 保存告警设置
            </button>
            <button type="button" className="cl-btn" onClick={handleTestWebhook} disabled={!household.webhookUrl || busy === 'webhook_test'}>
              <Send size={15} /> 发送测试告警
            </button>
          </div>
        </div>
      </section>

      {/* 4. Apple Health Shortcuts / Wearable Cloud Ingest API */}
      <section className="cl-card">
        <div className="cl-section-head">
          <div>
            <h2>iPhone 快捷指令自动同步 Apple 健康</h2>
            <p>无需等待上架 App Store，用 iOS 自动化每天把 Apple Watch/体脂秤数据推入家庭本</p>
          </div>
          <Key size={20} className="cl-accent-icon" />
        </div>

        <div className="cl-copy-row">
          <input
            type="text"
            value={newTokenLabel}
            onChange={e => setNewTokenLabel(e.target.value)}
            placeholder="设备标签（如：妈妈的 iPhone 快捷指令）"
          />
          <button type="button" className="cl-btn compact primary" onClick={handleCreateDeviceToken} disabled={busy === 'token'}>
            生成密钥
          </button>
        </div>

        {revealedToken && (
          <div className="cl-token-reveal">
            <strong>新生成设备密钥（请立即复制保存）：</strong>
            <code>{revealedToken}</code>
            <button
              type="button"
              className="cl-btn compact"
              onClick={() =>
                copyText(
                  `POST https://careloop.roomfit-lab.workers.dev/api/ingest/vitals\nAuthorization: Bearer ${revealedToken}\nBody: {"metricKey":"bp_sys","value":132,"source":"shortcuts_api","deviceName":"Apple Health"}`,
                  '快捷指令配置参数',
                )
              }
            >
              <Copy size={13} /> 复制快捷指令 POST 模板
            </button>
          </div>
        )}

        {deviceTokens.length > 0 && (
          <div className="cl-token-list">
            {deviceTokens.map(t => (
              <div key={t.id} className="cl-token-item">
                <div>
                  <strong>{t.label}</strong>
                  <small>
                    {t.tokenPrefix}•••• · {t.lastUsedAt ? `最近同步 ${t.lastUsedAt.slice(0, 16)}` : '尚未同步'}
                  </small>
                </div>
                <button
                  type="button"
                  className="cl-icon-btn danger"
                  aria-label="吊销密钥"
                  onClick={async () => {
                    const ws = await api.deleteDeviceToken(t.id)
                    onWorkspace(ws)
                    onNotify('已吊销该设备密钥')
                  }}
                >
                  <Trash2 size={15} />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  )
}
