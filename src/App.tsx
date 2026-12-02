import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import {
  Activity,
  AlertOctagon,
  AlertTriangle,
  BellRing,
  Check,
  CheckCircle2,
  FileText,
  HeartPulse,
  Plus,
  QrCode,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Type,
  Users,
  Watch,
  X,
} from 'lucide-react'
import { api, ApiError, isDoubleDoseError } from './api'
import {
  categoryLabel,
  getMetricsForKind,
  METRIC_MAP,
  slotDisplay,
  sourceLabel,
  statusBadgeLabel,
} from './clinicalRules'
import { AuthGate } from './components/AuthGate'
import { DevicesTab } from './components/DevicesTab'
import { FamilyTab } from './components/FamilyTab'
import { QrModal } from './components/QrModal'
import { PublicSharedSummaryView, SummaryTab } from './components/SummaryTab'
import { TrendChart } from './components/TrendChart'
import { hapticTap } from './nativeBridge'
import type {
  CareTask,
  DoubleDoseConflict,
  SharedSummaryPayload,
  TaskCategory,
  TaskScheduleType,
  TaskSlotLabel,
  WorkspacePayload,
} from './types'

type NavTab = 'today' | 'vitals' | 'devices' | 'summary' | 'family'

const NAV_TABS: Array<{ id: NavTab; label: string; icon: typeof CheckCircle2 }> = [
  { id: 'today', label: '今日', icon: CheckCircle2 },
  { id: 'vitals', label: '指标', icon: Activity },
  { id: 'devices', label: '手环权限', icon: Watch },
  { id: 'summary', label: '病历', icon: FileText },
  { id: 'family', label: '家庭', icon: Users },
]

function minutesFromHm(hm: string): number {
  const [h, m] = hm.split(':').map(n => Number(n) || 0)
  return h * 60 + m
}

export default function App() {
  const [loading, setLoading] = useState(true)
  const [workspace, setWorkspace] = useState<WorkspacePayload | null>(null)
  const [sharedData, setSharedData] = useState<SharedSummaryPayload | null>(null)
  const [tab, setTab] = useState<NavTab>('today')
  const [selectedProfileId, setSelectedProfileId] = useState<string>('all')
  const [seniorMode, setSeniorMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem('careloop.senior.v1') === '1'
    } catch {
      return false
    }
  })
  const [toast, setToast] = useState('')
  const [deepLinkTaskId, setDeepLinkTaskId] = useState<string | null>(null)

  // Modals & Drawers
  const [qrTask, setQrTask] = useState<CareTask | null>(null)
  const [doubleDoseGuard, setDoubleDoseGuard] = useState<{ task: CareTask; conflict: DoubleDoseConflict } | null>(null)
  const [addTaskOpen, setAddTaskOpen] = useState(false)
  const [addVitalOpen, setAddVitalOpen] = useState(false)

  // Vitals view state
  const [selectedMetricKey, setSelectedMetricKey] = useState<string>('')

  // Add Task Form
  const [tTitle, setTTitle] = useState('')
  const [tCategory, setTCategory] = useState<TaskCategory>('medication')
  const [tDosage, setTDosage] = useState('')
  const [tScheduleType, setTScheduleType] = useState<TaskScheduleType>('daily')
  const [tSlot, setTSlot] = useState<TaskSlotLabel>('morning')
  const [tDueTime, setTDueTime] = useState('08:30')
  const [tIntervalDays, setTIntervalDays] = useState(30)
  const [tGuardHours, setTGuardHours] = useState(4)
  const [tStock, setTStock] = useState('30')
  const [tUnit, setTUnit] = useState('粒')
  const [tNotes, setTNotes] = useState('')
  const [tProfileId, setTProfileId] = useState('')

  // Add Vital Form
  const [vProfileId, setVProfileId] = useState('')
  const [vMetricKey, setVMetricKey] = useState('')
  const [vValue, setVValue] = useState('')
  const [vDevice, setVDevice] = useState('')
  const [vNote, setVNote] = useState('')
  const [submitting, setSubmitting] = useState(false)

  const notify = useCallback((msg: string) => {
    setToast(msg)
  }, [])

  useEffect(() => {
    if (!toast) return
    const timer = setTimeout(() => setToast(''), 4200)
    return () => clearTimeout(timer)
  }, [toast])

  useEffect(() => {
    try {
      localStorage.setItem('careloop.senior.v1', seniorMode ? '1' : '0')
    } catch {
      /* ignore */
    }
  }, [seniorMode])

  const loadWorkspace = useCallback(async () => {
    try {
      const ws = await api.workspace()
      setWorkspace(ws)
      if (ws.profiles.length > 0) {
        setTProfileId(prev => prev || ws.profiles[0].id)
        setVProfileId(prev => prev || ws.profiles[0].id)
      }
    } catch {
      /* offline or unauthenticated */
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const shareSlug = params.get('share')?.trim()
    const taskParam = params.get('task')?.trim()
    if (taskParam) setDeepLinkTaskId(taskParam)

    if (shareSlug) {
      void api
        .getSharedSummary(shareSlug)
        .then(data => {
          setSharedData(data)
          setLoading(false)
        })
        .catch(() => {
          notify('分享链接已失效或关闭。')
          void loadWorkspace()
        })
      return
    }
    void loadWorkspace()
  }, [loadWorkspace, notify])

  const profiles = workspace?.profiles ?? []
  const tasks = workspace?.tasks ?? []
  const vitals = workspace?.vitals ?? []
  const household = workspace?.household ?? null
  const user = workspace?.user ?? null

  const activeProfile = useMemo(() => {
    if (selectedProfileId !== 'all') {
      return profiles.find(p => p.id === selectedProfileId) || profiles[0] || null
    }
    return profiles[0] || null
  }, [profiles, selectedProfileId])

  const filteredTasks = useMemo(() => {
    if (selectedProfileId === 'all') return tasks
    return tasks.filter(t => t.profileId === selectedProfileId)
  }, [tasks, selectedProfileId])

  const profileMap = useMemo(() => new Map(profiles.map(p => [p.id, p])), [profiles])

  // Compute overdue & low-stock alerts
  const nowMinutes = minutesFromHm(workspace?.serverTimeHm || '09:00')
  const overdueThreshold = household?.overdueMinutes ?? 30
  const overdueTasks = useMemo(
    () =>
      tasks.filter(
        t =>
          t.scheduleType === 'daily' &&
          t.todayCheckins.length === 0 &&
          nowMinutes - minutesFromHm(t.dueTime) >= overdueThreshold,
      ),
    [tasks, nowMinutes, overdueThreshold],
  )
  const lowStockTasks = useMemo(
    () =>
      tasks.filter(
        t => t.stockRemaining !== null && t.stockAlertThreshold > 0 && t.stockRemaining <= t.stockAlertThreshold,
      ),
    [tasks],
  )

  const dailyTasksTotal = filteredTasks.filter(t => t.scheduleType === 'daily').length
  const dailyTasksDone = filteredTasks.filter(t => t.scheduleType === 'daily' && t.todayCheckins.length > 0).length

  // Vitals metrics for currently focused profile
  const vitalTargetProfile = activeProfile
  const availableMetrics = useMemo(
    () => (vitalTargetProfile ? getMetricsForKind(vitalTargetProfile.kind) : []),
    [vitalTargetProfile],
  )

  useEffect(() => {
    if (availableMetrics.length > 0 && !availableMetrics.some(m => m.key === selectedMetricKey)) {
      setSelectedMetricKey(availableMetrics[0].key)
    }
  }, [availableMetrics, selectedMetricKey])

  const vitalProfileLogs = useMemo(
    () => (vitalTargetProfile ? vitals.filter(v => v.profileId === vitalTargetProfile.id) : []),
    [vitals, vitalTargetProfile],
  )

  // Detect 90-day pet/senior weight drop >= 7%
  const weightDropWarning = useMemo(() => {
    if (!vitalTargetProfile) return null
    const wKey =
      vitalTargetProfile.kind === 'pet_cat'
        ? 'weight_cat'
        : vitalTargetProfile.kind === 'pet_dog'
          ? 'weight_dog'
          : 'weight_human'
    const wLogs = vitalProfileLogs
      .filter(v => v.metricKey === wKey)
      .sort((a, b) => Date.parse(a.recordedAt) - Date.parse(b.recordedAt))
    if (wLogs.length < 2) return null
    const first = wLogs[0].value
    const latest = wLogs[wLogs.length - 1].value
    if (first <= 0) return null
    const pct = ((first - latest) / first) * 100
    if (pct >= 7) {
      return `近阶段体重从 ${first}kg 下降至 ${latest}kg（降幅 ${pct.toFixed(1)}%），建议留意食欲与饮水并尽早复查！`
    }
    return null
  }, [vitalTargetProfile, vitalProfileLogs])

  // Check-in Action (with Server-Side 4-Hour Anti-Double-Dosing Shield!)
  const handleCheckin = async (task: CareTask, force = false) => {
    try {
      const res = await api.checkinTask(task.id, force ? '家人二次确认强制补录' : '', force)
      setWorkspace(res.workspace)
      setDoubleDoseGuard(null)
      if (deepLinkTaskId === task.id) setDeepLinkTaskId(null)
      await hapticTap('success')
      notify(`已完成「${task.title}」打卡，已实时同步全家人！`)
    } catch (err) {
      if (isDoubleDoseError(err)) {
        await hapticTap('warning')
        setDoubleDoseGuard({ task, conflict: err.data })
        return
      }
      notify(err instanceof ApiError ? err.message : '打卡失败，请检查网络')
    }
  }

  const handleUndoCheckin = async (checkinId: string) => {
    try {
      const ws = await api.undoCheckin(checkinId)
      setWorkspace(ws)
      notify('已撤销本次打卡记录')
    } catch (err) {
      notify(err instanceof ApiError ? err.message : '撤销失败')
    }
  }

  const handleCreateTask = async (e: FormEvent) => {
    e.preventDefault()
    const pid = tProfileId || activeProfile?.id || profiles[0]?.id
    if (!pid || !tTitle.trim()) return
    setSubmitting(true)
    try {
      const res = await api.createTask({
        profileId: pid,
        title: tTitle.trim(),
        category: tCategory,
        dosage: tDosage.trim(),
        scheduleType: tScheduleType,
        slotLabel: tScheduleType === 'periodic' ? 'periodic' : tSlot,
        dueTime: tDueTime,
        intervalDays: tScheduleType === 'periodic' ? tIntervalDays : null,
        guardHours: tGuardHours,
        stockRemaining: tStock.trim() ? Number(tStock) : null,
        stockUnit: tUnit.trim() || '粒',
        stockAlertThreshold: 7,
        notes: tNotes.trim(),
      })
      setWorkspace(res.workspace)
      setTTitle('')
      setTDosage('')
      setTNotes('')
      setAddTaskOpen(false)
      notify('已添加任务并同步给全家人！')
    } catch (err) {
      notify(err instanceof ApiError ? err.message : '添加任务失败')
    } finally {
      setSubmitting(false)
    }
  }

  const handleCreateVital = async (e: FormEvent) => {
    e.preventDefault()
    const pid = vProfileId || vitalTargetProfile?.id || profiles[0]?.id
    const mKey = vMetricKey || selectedMetricKey
    const numVal = Number(vValue)
    if (!pid || !mKey || !Number.isFinite(numVal)) return
    setSubmitting(true)
    try {
      const res = await api.recordVital({
        profileId: pid,
        metricKey: mKey,
        value: numVal,
        unit: METRIC_MAP[mKey]?.unit || '',
        source: 'manual',
        deviceName: vDevice.trim(),
        note: vNote.trim(),
      })
      setWorkspace(res.workspace)
      setVValue('')
      setVNote('')
      setAddVitalOpen(false)
      setSelectedMetricKey(mKey)
      notify(
        res.status === 'normal'
          ? '体征已记录（处于正常参考区间）'
          : `⚠️ 已记录并自动标红：${METRIC_MAP[mKey]?.shortLabel || mKey} ${numVal} (${statusBadgeLabel(res.status as 'normal' | 'low' | 'high' | 'critical')})`,
      )
    } catch (err) {
      notify(err instanceof ApiError ? err.message : '录入指标失败')
    } finally {
      setSubmitting(false)
    }
  }

  // Deep-linked task from Pillbox QR Code
  const qrTargetTask = useMemo(
    () => (deepLinkTaskId ? tasks.find(t => t.id === deepLinkTaskId) || null : null),
    [deepLinkTaskId, tasks],
  )

  if (sharedData) {
    return (
      <PublicSharedSummaryView
        data={sharedData}
        onExit={() => {
          setSharedData(null)
          const u = new URL(window.location.href)
          u.searchParams.delete('share')
          window.history.replaceState({}, '', u.toString())
          void loadWorkspace()
        }}
      />
    )
  }

  if (loading) {
    return (
      <div className="cl-stage">
        <div className="cl-phone-shell cl-loading">
          <div className="cl-brand-badge">
            <HeartPulse size={26} />
          </div>
          <p>正在连接家庭云端健康本…</p>
        </div>
      </div>
    )
  }

  if (!user || !household) {
    return (
      <div className="cl-stage">
        <div className="cl-phone-shell">
          <AuthGate
            onSuccess={ws => {
              setWorkspace(ws)
              if (ws.profiles[0]) {
                setTProfileId(ws.profiles[0].id)
                setVProfileId(ws.profiles[0].id)
              }
              notify(`欢迎回来，${ws.user?.displayName}！已连接「${ws.household?.name}」`)
            }}
          />
        </div>
      </div>
    )
  }

  const activeTabIdx = NAV_TABS.findIndex(t => t.id === tab)

  // Group tasks by slot
  const slotOrder: TaskSlotLabel[] = ['morning', 'noon', 'evening', 'bedtime', 'periodic']
  const groupedTasks = slotOrder
    .map(slot => ({
      slot,
      items: filteredTasks.filter(t => t.slotLabel === slot),
    }))
    .filter(g => g.items.length > 0)

  return (
    <div className={`cl-stage ${seniorMode ? 'senior-mode' : ''}`}>
      <div className="cl-phone-shell">
        {/* Sticky Liquid Glass Header */}
        <header className="cl-header no-print">
          <div className="cl-header-brand">
            <span className="cl-mini-logo">
              <HeartPulse size={16} />
            </span>
            <div>
              <h1>CareLoop 宠家护</h1>
              <small>
                {household.name} · {household.members.length}人协同
              </small>
            </div>
          </div>

          <div className="cl-header-actions">
            {workspace?.isPlatformAdmin && (
              <button
                type="button"
                className="cl-pill-btn active"
                onClick={() => setTab('family')}
                title="打开平台总控后台"
              >
                <ShieldCheck size={13} /> 总控
              </button>
            )}
            <button
              type="button"
              className={`cl-pill-btn ${seniorMode ? 'active' : ''}`}
              onClick={() => setSeniorMode(v => !v)}
              title="切换长辈大字关怀模式"
            >
              <Type size={13} /> {seniorMode ? '大字开' : '大字'}
            </button>
            <button
              type="button"
              className="cl-icon-btn"
              onClick={() => {
                void loadWorkspace()
                notify('已同步最新家庭记录')
              }}
              aria-label="刷新云端同步"
            >
              <RefreshCw size={15} />
            </button>
          </div>
        </header>

        {/* Scrollable Content Canvas */}
        <main className="cl-main">
          {/* Profile Switcher Bar (Today / Vitals / Summary) */}
          {(tab === 'today' || tab === 'vitals' || tab === 'summary') && (
            <div className="cl-profile-strip no-print" role="tablist" aria-label="照护对象切换">
              {tab === 'today' && (
                <button
                  type="button"
                  className={`cl-profile-pill ${selectedProfileId === 'all' ? 'active' : ''}`}
                  onClick={() => setSelectedProfileId('all')}
                >
                  全部 ({profiles.length})
                </button>
              )}
              {profiles.map(p => {
                const isSelected =
                  tab === 'today' ? selectedProfileId === p.id : activeProfile?.id === p.id
                return (
                  <button
                    key={p.id}
                    type="button"
                    className={`cl-profile-pill ${isSelected ? 'active' : ''}`}
                    onClick={() => setSelectedProfileId(p.id)}
                  >
                    <span>{p.avatarEmoji}</span> {p.name}
                  </button>
                )
              })}
              <button
                type="button"
                className="cl-profile-pill ghost"
                onClick={() => setTab('family')}
                aria-label="管理档案"
              >
                + 管理
              </button>
            </div>
          )}

          {/* QR Deep Link Instant Action Banner */}
          {qrTargetTask && (
            <div className="cl-qr-deeplink no-print">
              <div>
                <strong>📷 药盒扫码直达：{qrTargetTask.title}</strong>
                <small>
                  {profileMap.get(qrTargetTask.profileId)?.name} · {qrTargetTask.dosage || '按计划剂量'}
                </small>
              </div>
              <div style={{ display: 'flex', gap: 6 }}>
                <button type="button" className="cl-btn compact primary" onClick={() => void handleCheckin(qrTargetTask)}>
                  1 秒打卡
                </button>
                <button type="button" className="cl-icon-btn" onClick={() => setDeepLinkTaskId(null)}>
                  <X size={14} />
                </button>
              </div>
            </div>
          )}

          {/* ===================== TAB 1: TODAY ===================== */}
          {tab === 'today' && (
            <div className="cl-stack">
              {/* Hero Summary Card */}
              <section className="cl-hero-card">
                <div className="cl-hero-top">
                  <div>
                    <span className="cl-hero-date">
                      {workspace?.serverDate} · 防重喂协同看板
                    </span>
                    <h2>
                      今日已完成 <strong>{dailyTasksDone}</strong> / {dailyTasksTotal} 项
                    </h2>
                  </div>
                  <button
                    type="button"
                    className="cl-btn compact light"
                    onClick={() => {
                      setTProfileId(activeProfile?.id || profiles[0]?.id || '')
                      setAddTaskOpen(true)
                    }}
                  >
                    <Plus size={14} /> 加任务
                  </button>
                </div>

                <div className="cl-progress-track">
                  <div
                    className="cl-progress-fill"
                    style={{
                      width: `${dailyTasksTotal > 0 ? Math.round((dailyTasksDone / dailyTasksTotal) * 100) : 100}%`,
                    }}
                  />
                </div>

                <div className="cl-hero-badges">
                  <span className="cl-hero-chip">
                    <ShieldCheck size={13} /> 4h 防重喂保护已激活
                  </span>
                  <button type="button" className="cl-hero-chip clickable" onClick={() => setTab('devices')}>
                    <BellRing size={13} /> {household.webhookEnabled ? '超时兜底告警已开' : '配置超时告警 / 日历'}
                  </button>
                </div>
              </section>

              {/* Overdue & Low-Stock Alerts */}
              {overdueTasks.length > 0 && (
                <div className="cl-alert-strip is-danger">
                  <AlertOctagon size={16} />
                  <div>
                    <strong>{overdueTasks.length} 项任务已超时未打卡</strong>
                    <small>
                      {overdueTasks
                        .map(t => `${profileMap.get(t.profileId)?.name || ''}「${t.title}」(${t.dueTime})`)
                        .join('、')}
                    </small>
                  </div>
                </div>
              )}

              {lowStockTasks.length > 0 && (
                <div className="cl-alert-strip is-warn">
                  <AlertTriangle size={16} />
                  <div>
                    <strong>药品余量不足预警</strong>
                    <small>
                      {lowStockTasks
                        .map(t => `「${t.title}」仅剩 ${t.stockRemaining}${t.stockUnit}`)
                        .join(' · ')}
                    </small>
                  </div>
                </div>
              )}

              {/* Task Timeline Groups */}
              {groupedTasks.length === 0 ? (
                <div className="cl-card cl-empty">
                  <p>当前对象还没有用药、驱虫或测量计划。</p>
                  <button type="button" className="cl-btn primary" onClick={() => setAddTaskOpen(true)}>
                    <Plus size={15} /> 添加第一项计划
                  </button>
                </div>
              ) : (
                groupedTasks.map(({ slot, items }) => {
                  const info = slotDisplay(slot)
                  return (
                    <section key={slot} className="cl-slot-group">
                      <div className="cl-slot-title">
                        <span>{info.icon}</span> {info.label}
                      </div>

                      {items.map(task => {
                        const prof = profileMap.get(task.profileId)
                        const latestToday = task.todayCheckins[0] || null
                        const isDone = Boolean(latestToday)
                        const isOverdue =
                          task.scheduleType === 'daily' &&
                          !isDone &&
                          nowMinutes - minutesFromHm(task.dueTime) >= overdueThreshold

                        return (
                          <div key={task.id} className={`cl-task-card ${isDone ? 'is-done' : ''} ${isOverdue ? 'is-overdue' : ''}`}>
                            <div className="cl-task-top">
                              <div className="cl-task-meta">
                                <span className="cl-task-who">
                                  {prof?.avatarEmoji} {prof?.name}
                                </span>
                                <span className="cl-tag">{categoryLabel(task.category)}</span>
                                <span className="cl-task-time">
                                  {task.scheduleType === 'daily'
                                    ? task.dueTime
                                    : `下次 ${task.nextDueDate || '待定'}`}
                                </span>
                              </div>
                              <div className="cl-task-tools">
                                <button
                                  type="button"
                                  className="cl-icon-btn"
                                  title="生成药盒扫码贴纸"
                                  onClick={() => setQrTask(task)}
                                >
                                  <QrCode size={14} />
                                </button>
                                <button
                                  type="button"
                                  className="cl-icon-btn danger"
                                  title="删除任务"
                                  onClick={async () => {
                                    if (!window.confirm(`确定停用任务「${task.title}」吗？`)) return
                                    const ws = await api.deleteTask(task.id)
                                    setWorkspace(ws)
                                    notify('已移除任务')
                                  }}
                                >
                                  <Trash2 size={14} />
                                </button>
                              </div>
                            </div>

                            <h3 className="cl-task-name">{task.title}</h3>
                            <p className="cl-task-dosage">
                              {task.dosage || '按医嘱执行'} · 防重喂锁 {task.guardHours}h
                              {task.stockRemaining !== null && (
                                <span
                                  className={
                                    task.stockRemaining <= task.stockAlertThreshold ? 'cl-stock-low' : ''
                                  }
                                >
                                  {' '}
                                  · 余 {task.stockRemaining} {task.stockUnit}
                                </span>
                              )}
                            </p>

                            {latestToday ? (
                              <div className="cl-done-bar">
                                <div className="cl-done-info">
                                  <Check size={15} />
                                  <span>
                                    <strong>{latestToday.actorName}</strong> 于{' '}
                                    {new Date(latestToday.checkedAt).toLocaleTimeString('zh-CN', {
                                      hour: '2-digit',
                                      minute: '2-digit',
                                    })}{' '}
                                    已完成
                                  </span>
                                </div>
                                <div className="cl-done-actions">
                                  <button
                                    type="button"
                                    className="cl-btn compact warn-outline"
                                    onClick={() => void handleCheckin(task, false)}
                                    title="再次点击将触发防重喂锁拦截"
                                  >
                                    再次打卡
                                  </button>
                                  <button
                                    type="button"
                                    className="cl-icon-btn"
                                    title="撤销本次误打卡"
                                    onClick={() => void handleUndoCheckin(latestToday.id)}
                                  >
                                    <RotateCcw size={13} />
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <button
                                type="button"
                                className={`cl-checkin-btn ${isOverdue ? 'is-urgent' : ''}`}
                                onClick={() => void handleCheckin(task, false)}
                              >
                                <CheckCircle2 size={17} />
                                {isOverdue ? '已超时 · 立即喂药打卡' : '一键打卡（同步全家人）'}
                              </button>
                            )}
                          </div>
                        )
                      })}
                    </section>
                  )
                })
              )}
            </div>
          )}

          {/* ===================== TAB 2: VITALS ===================== */}
          {tab === 'vitals' && (
            <div className="cl-stack">
              <div className="cl-section-bar">
                <div>
                  <h2>{vitalTargetProfile ? `${vitalTargetProfile.avatarEmoji} ${vitalTargetProfile.name} 的指标趋势` : '指标趋势'}</h2>
                  <p>支持手环/蓝牙血压计同步 + 医院化验单录入，超标自动标红</p>
                </div>
                <div style={{ display: 'flex', gap: 6 }}>
                  <button
                    type="button"
                    className="cl-btn compact"
                    onClick={() => setTab('devices')}
                  >
                    <Watch size={13} /> 设备同步
                  </button>
                  <button
                    type="button"
                    className="cl-btn compact primary"
                    onClick={() => {
                      setVProfileId(vitalTargetProfile?.id || profiles[0]?.id || '')
                      setVMetricKey(selectedMetricKey || availableMetrics[0]?.key || '')
                      setAddVitalOpen(true)
                    }}
                  >
                    <Plus size={14} /> 录指标
                  </button>
                </div>
              </div>

              {weightDropWarning && (
                <div className="cl-alert-strip is-danger">
                  <AlertTriangle size={16} />
                  <div>
                    <strong>体重持续下降预警</strong>
                    <small>{weightDropWarning}</small>
                  </div>
                </div>
              )}

              {/* Metric Pills */}
              <div className="cl-metric-strip">
                {availableMetrics.map(m => {
                  const latest = vitalProfileLogs.find(l => l.metricKey === m.key)
                  return (
                    <button
                      key={m.key}
                      type="button"
                      className={`cl-metric-pill ${selectedMetricKey === m.key ? 'active' : ''} ${
                        latest && latest.status !== 'normal' ? `has-${latest.status}` : ''
                      }`}
                      onClick={() => setSelectedMetricKey(m.key)}
                    >
                      <span>{m.shortLabel}</span>
                      {latest && (
                        <strong>
                          {latest.value}
                          {latest.status !== 'normal' ? '!' : ''}
                        </strong>
                      )}
                    </button>
                  )
                })}
              </div>

              {/* Trend Chart */}
              {vitalTargetProfile && selectedMetricKey && (
                <TrendChart
                  metricKey={selectedMetricKey}
                  profileKind={vitalTargetProfile.kind}
                  logs={vitalProfileLogs}
                />
              )}

              {/* Honest Wearable Capability Hint */}
              {selectedMetricKey && METRIC_MAP[selectedMetricKey] && (
                <div className="cl-hint-card">
                  <strong>
                    {METRIC_MAP[selectedMetricKey].wearableCapable === 'band'
                      ? '⌚ 手环可自动同步'
                      : METRIC_MAP[selectedMetricKey].wearableCapable === 'ble_medical'
                        ? '📶 蓝牙医疗外设 / 系统健康可同步'
                        : '🧪 需医院抽血化验单手动录入'}
                  </strong>
                  <span>{METRIC_MAP[selectedMetricKey].wearableHint}</span>
                </div>
              )}

              {/* Full Vital Log History */}
              <section className="cl-card">
                <div className="cl-section-head">
                  <h3>历史记录（{vitalProfileLogs.length} 条）</h3>
                </div>
                {vitalProfileLogs.length === 0 ? (
                  <p className="cl-muted">暂无历史记录，可点击右上角「录指标」或前往「手环权限」模拟/连接蓝牙外设。</p>
                ) : (
                  <div className="cl-log-list">
                    {vitalProfileLogs.slice(0, 25).map(v => (
                      <div key={v.id} className={`cl-log-item is-${v.status}`}>
                        <div className="cl-log-main">
                          <div className="cl-log-title">
                            <strong>
                              {METRIC_MAP[v.metricKey]?.shortLabel || v.metricKey}：{v.value} {v.unit}
                            </strong>
                            <span className={`cl-status-pill is-${v.status}`}>{statusBadgeLabel(v.status)}</span>
                          </div>
                          <small>
                            {v.recordedAt.slice(0, 16).replace('T', ' ')} · {sourceLabel(v.source)}
                            {v.deviceName ? `（${v.deviceName}）` : ''}
                          </small>
                          {v.note && <p>{v.note}</p>}
                        </div>
                        <button
                          type="button"
                          className="cl-icon-btn danger"
                          aria-label="删除记录"
                          onClick={async () => {
                            const ws = await api.deleteVital(v.id)
                            setWorkspace(ws)
                            notify('已删除该条指标记录')
                          }}
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>
          )}

          {/* ===================== TAB 3: DEVICES & PERMISSIONS ===================== */}
          {tab === 'devices' && (
            <DevicesTab
              household={household}
              profiles={profiles}
              activeProfile={activeProfile}
              tasks={tasks}
              deviceTokens={workspace?.deviceTokens || []}
              onWorkspace={setWorkspace}
              onNotify={notify}
            />
          )}

          {/* ===================== TAB 4: 1-PAGE SUMMARY ===================== */}
          {tab === 'summary' && (
            <SummaryTab
              profile={activeProfile}
              householdName={household.name}
              tasks={tasks}
              vitals={vitals}
              onShareUpdated={(pid, slug, enabled) => {
                setWorkspace(prev =>
                  prev
                    ? {
                        ...prev,
                        profiles: prev.profiles.map(p =>
                          p.id === pid ? { ...p, shareSlug: slug, shareEnabled: enabled } : p,
                        ),
                      }
                    : prev,
                )
              }}
              onNotify={notify}
            />
          )}

          {/* ===================== TAB 5: FAMILY ===================== */}
          {tab === 'family' && (
            <FamilyTab
              user={user}
              isPlatformAdmin={Boolean(workspace?.isPlatformAdmin)}
              isDemoSession={Boolean(workspace?.isDemoSession)}
              household={household}
              profiles={profiles}
              onWorkspace={setWorkspace}
              onLogout={async () => {
                await api.logout()
                setWorkspace(null)
                notify('已安全退出登录')
              }}
              onNotify={notify}
            />
          )}
        </main>

        {/* Floating iOS Liquid Glass Bottom TabBar */}
        <nav className="cl-tabbar no-print" aria-label="主导航">
          <span
            className="cl-tab-thumb"
            aria-hidden="true"
            style={{
              width: `calc((100% - 8px) / ${NAV_TABS.length})`,
              transform: `translateX(${activeTabIdx * 100}%)`,
            }}
          />
          {NAV_TABS.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              className={tab === id ? 'active' : ''}
              aria-pressed={tab === id}
              onClick={() => {
                void hapticTap('light')
                setTab(id)
              }}
            >
              <Icon size={19} strokeWidth={1.8} />
              <span>{label}</span>
            </button>
          ))}
        </nav>

        {/* Dynamic Island Toast */}
        {toast && (
          <div className="cl-toast no-print" role="status">
            <span>{toast}</span>
            <button type="button" onClick={() => setToast('')} aria-label="关闭提示">
              <X size={14} />
            </button>
          </div>
        )}

        {/* ==================== 4-HOUR ANTI-DOUBLE-DOSING SHIELD MODAL ==================== */}
        {doubleDoseGuard && (
          <div className="cl-modal-backdrop" onClick={() => setDoubleDoseGuard(null)}>
            <div className="cl-modal-sheet is-danger-sheet" onClick={e => e.stopPropagation()} role="alertdialog">
              <div className="cl-shield-icon">
                <ShieldAlert size={34} />
              </div>
              <h3>⚠️ 防重喂安全锁已拦截！</h3>
              <p className="cl-shield-main">
                <strong>{doubleDoseGuard.conflict.lastCheckin.actorName}</strong> 已在{' '}
                <strong>{doubleDoseGuard.conflict.minutesAgo} 分钟前</strong> 完成了「
                {doubleDoseGuard.task.title}」打卡！
              </p>
              <div className="cl-shield-detail">
                <div>
                  上次打卡时间：
                  <strong>
                    {new Date(doubleDoseGuard.conflict.lastCheckin.checkedAt).toLocaleTimeString('zh-CN', {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </strong>
                </div>
                <div>安全保护间隔：{doubleDoseGuard.conflict.guardHours} 小时内严禁重复给药</div>
                {doubleDoseGuard.conflict.lastCheckin.doseNote && (
                  <div>备注：{doubleDoseGuard.conflict.lastCheckin.doseNote}</div>
                )}
              </div>
              <div className="cl-modal-actions vertical">
                <button
                  type="button"
                  className="cl-btn primary full"
                  onClick={() => setDoubleDoseGuard(null)}
                >
                  幸好提醒了，取消本次给药
                </button>
                <button
                  type="button"
                  className="cl-btn danger-ghost full"
                  onClick={() => void handleCheckin(doubleDoseGuard.task, true)}
                >
                  已确认医嘱需补喂，强制记录
                </button>
              </div>
            </div>
          </div>
        )}

        {/* ==================== ADD TASK SHEET ==================== */}
        {addTaskOpen && (
          <div className="cl-modal-backdrop" onClick={() => setAddTaskOpen(false)}>
            <div className="cl-modal-sheet" onClick={e => e.stopPropagation()} role="dialog">
              <div className="cl-modal-head">
                <h3>添加用药 / 驱虫 / 测量任务</h3>
                <button type="button" className="cl-icon-btn" onClick={() => setAddTaskOpen(false)}>
                  <X size={18} />
                </button>
              </div>
              <form onSubmit={handleCreateTask} className="cl-form">
                <div className="cl-form-grid2">
                  <label className="cl-field">
                    <span>照护对象</span>
                    <select value={tProfileId} onChange={e => setTProfileId(e.target.value)}>
                      {profiles.map(p => (
                        <option key={p.id} value={p.id}>
                          {p.avatarEmoji} {p.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="cl-field">
                    <span>分类</span>
                    <select value={tCategory} onChange={e => setTCategory(e.target.value as TaskCategory)}>
                      <option value="medication">用药</option>
                      <option value="deworm">驱虫</option>
                      <option value="vaccine">疫苗</option>
                      <option value="measurement">血压/血糖监测</option>
                      <option value="recheck">医院复查</option>
                      <option value="care">日常护理</option>
                    </select>
                  </label>
                </div>

                <label className="cl-field">
                  <span>任务名称</span>
                  <input required placeholder="如：氨氯地平降压片 / 体外驱虫" value={tTitle} onChange={e => setTTitle(e.target.value)} />
                </label>

                <label className="cl-field">
                  <span>剂量与方法</span>
                  <input placeholder="如：半粒混罐头 / 5mg 温水送服" value={tDosage} onChange={e => setTDosage(e.target.value)} />
                </label>

                <div className="cl-form-grid2">
                  <label className="cl-field">
                    <span>频次</span>
                    <select value={tScheduleType} onChange={e => setTScheduleType(e.target.value as TaskScheduleType)}>
                      <option value="daily">每日定时</option>
                      <option value="periodic">按周期（如每30天）</option>
                    </select>
                  </label>
                  {tScheduleType === 'daily' ? (
                    <label className="cl-field">
                      <span>时段</span>
                      <select value={tSlot} onChange={e => setTSlot(e.target.value as TaskSlotLabel)}>
                        <option value="morning">🌅 早间</option>
                        <option value="noon">☀️ 午间</option>
                        <option value="evening">🌆 晚间</option>
                        <option value="bedtime">🌙 睡前</option>
                      </select>
                    </label>
                  ) : (
                    <label className="cl-field">
                      <span>间隔天数</span>
                      <input type="number" min={1} value={tIntervalDays} onChange={e => setTIntervalDays(Number(e.target.value) || 30)} />
                    </label>
                  )}
                </div>

                <div className="cl-form-grid3">
                  <label className="cl-field">
                    <span>提醒时间</span>
                    <input type="time" value={tDueTime} onChange={e => setTDueTime(e.target.value)} />
                  </label>
                  <label className="cl-field">
                    <span>防重喂锁(h)</span>
                    <input type="number" min={1} max={72} value={tGuardHours} onChange={e => setTGuardHours(Number(e.target.value) || 4)} />
                  </label>
                  <label className="cl-field">
                    <span>余量 ({tUnit})</span>
                    <input type="number" min={0} value={tStock} onChange={e => setTStock(e.target.value)} />
                  </label>
                </div>

                <label className="cl-field">
                  <span>单位 / 备注</span>
                  <div className="cl-form-grid2">
                    <input placeholder="单位：粒/片/支" value={tUnit} onChange={e => setTUnit(e.target.value)} />
                    <input placeholder="注意事项" value={tNotes} onChange={e => setTNotes(e.target.value)} />
                  </div>
                </label>

                <button type="submit" className="cl-btn primary full" disabled={submitting}>
                  {submitting ? '保存中…' : '保存任务并同步全家'}
                </button>
              </form>
            </div>
          </div>
        )}

        {/* ==================== ADD VITAL SHEET ==================== */}
        {addVitalOpen && (
          <div className="cl-modal-backdrop" onClick={() => setAddVitalOpen(false)}>
            <div className="cl-modal-sheet" onClick={e => e.stopPropagation()} role="dialog">
              <div className="cl-modal-head">
                <h3>记录体征 / 医院化验单指标</h3>
                <button type="button" className="cl-icon-btn" onClick={() => setAddVitalOpen(false)}>
                  <X size={18} />
                </button>
              </div>
              <form onSubmit={handleCreateVital} className="cl-form">
                <label className="cl-field">
                  <span>照护对象</span>
                  <select
                    value={vProfileId}
                    onChange={e => {
                      setVProfileId(e.target.value)
                      const nextP = profiles.find(p => p.id === e.target.value)
                      if (nextP) setVMetricKey(getMetricsForKind(nextP.kind)[0]?.key || '')
                    }}
                  >
                    {profiles.map(p => (
                      <option key={p.id} value={p.id}>
                        {p.avatarEmoji} {p.name}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="cl-field">
                  <span>指标类型</span>
                  <select value={vMetricKey} onChange={e => setVMetricKey(e.target.value)}>
                    {getMetricsForKind(profiles.find(p => p.id === vProfileId)?.kind || 'pet_cat').map(m => (
                      <option key={m.key} value={m.key}>
                        {m.label} ({m.unit})
                      </option>
                    ))}
                  </select>
                </label>

                <label className="cl-field">
                  <span>
                    实测数值（{METRIC_MAP[vMetricKey]?.unit || ''} · 正常 {METRIC_MAP[vMetricKey]?.normalMin}–
                    {METRIC_MAP[vMetricKey]?.normalMax}）
                  </span>
                  <input
                    type="number"
                    step="any"
                    required
                    placeholder={METRIC_MAP[vMetricKey]?.placeholder || '输入数值'}
                    value={vValue}
                    onChange={e => setVValue(e.target.value)}
                  />
                </label>

                <label className="cl-field">
                  <span>检测医院 / 设备（选填）</span>
                  <input placeholder="如：瑞鹏生化仪 / 欧姆龙血压计" value={vDevice} onChange={e => setVDevice(e.target.value)} />
                </label>

                <label className="cl-field">
                  <span>状态备注（选填）</span>
                  <input placeholder="如：空腹测 / 精神和饮水良好" value={vNote} onChange={e => setVNote(e.target.value)} />
                </label>

                <button type="submit" className="cl-btn primary full" disabled={submitting}>
                  {submitting ? '写入并校验异常区间…' : '保存并自动判定是否超标'}
                </button>
              </form>
            </div>
          </div>
        )}

        {/* ==================== PILLBOX QR MODAL ==================== */}
        <QrModal
          task={qrTask}
          profile={qrTask ? profileMap.get(qrTask.profileId) || null : null}
          onClose={() => setQrTask(null)}
        />
      </div>
    </div>
  )
}
