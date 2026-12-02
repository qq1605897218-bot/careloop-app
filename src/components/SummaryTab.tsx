import { useMemo, useState } from 'react'
import { AlertTriangle, Copy, FileText, Link2, Printer, Share2 } from 'lucide-react'
import { api, ApiError } from '../api'
import { kindLabel, METRIC_MAP, sourceLabel, statusBadgeLabel } from '../clinicalRules'
import type { CareProfile, CareTask, SharedSummaryPayload, VitalLog } from '../types'

type Props = {
  profile: CareProfile | null
  householdName: string
  tasks: CareTask[]
  vitals: VitalLog[]
  onShareUpdated: (profileId: string, shareSlug: string, shareEnabled: boolean) => void
  onNotify: (msg: string) => void
}

export function SummaryTab({ profile, householdName, tasks, vitals, onShareUpdated, onNotify }: Props) {
  const [sharing, setSharing] = useState(false)

  const profileTasks = useMemo(
    () => (profile ? tasks.filter(t => t.profileId === profile.id) : []),
    [tasks, profile],
  )
  const profileVitals = useMemo(
    () => (profile ? vitals.filter(v => v.profileId === profile.id) : []),
    [vitals, profile],
  )

  const latestByMetric = useMemo(() => {
    const map = new Map<string, VitalLog>()
    for (const v of profileVitals) {
      if (!map.has(v.metricKey)) map.set(v.metricKey, v)
    }
    return Array.from(map.values())
  }, [profileVitals])

  const abnormalVitals = useMemo(
    () => profileVitals.filter(v => v.status !== 'normal').slice(0, 8),
    [profileVitals],
  )

  if (!profile) {
    return (
      <div className="cl-card cl-empty">
        <p>请先在「家庭」页添加一个照护档案（宠物或家人），即可一键生成给医生看的 1 页纸病历摘要。</p>
      </div>
    )
  }

  const shareUrl =
    profile.shareSlug && profile.shareEnabled
      ? `https://careloop.roomfit-lab.workers.dev/?share=${profile.shareSlug}`
      : ''

  const plainSummaryText = [
    `【CareLoop 1页纸就诊病历摘要】`,
    `对象：${profile.avatarEmoji} ${profile.name}（${kindLabel(profile.kind)}${profile.speciesLabel ? ' · ' + profile.speciesLabel : ''}）`,
    profile.birthYear ? `出生年份：${profile.birthYear}（约 ${new Date().getFullYear() - profile.birthYear} 岁）` : '',
    `⚠️ 过敏与禁忌：${profile.allergies || '暂无已知过敏史'}`,
    `慢病 / 既往史：${profile.conditions || '无'}`,
    `常用医院/医生：${profile.doctorInfo || '未填写'}`,
    '',
    `当前在服药物与照护（${profileTasks.length} 项）：`,
    ...profileTasks.map(
      t =>
        `- ${t.title}（${t.dosage || '按医嘱'} · ${t.scheduleType === 'daily' ? '每日 ' + t.dueTime : '每 ' + t.intervalDays + ' 天'}）${
          t.lastCheckin ? `｜最近记录：${t.lastCheckin.actorName} @ ${t.lastCheckin.checkedAt.slice(0, 16).replace('T', ' ')}` : ''
        }`,
    ),
    '',
    `近期异常指标预警（${abnormalVitals.length} 条）：`,
    ...(abnormalVitals.length === 0
      ? ['- 近期无异常指标']
      : abnormalVitals.map(
          v =>
            `- ${v.recordedAt.slice(0, 10)} ${METRIC_MAP[v.metricKey]?.label || v.metricKey}: ${v.value} ${v.unit} [${statusBadgeLabel(v.status)}] (${sourceLabel(v.source)})`,
        )),
    '',
    '注：本摘要由家庭健康记录自动汇总，供问诊沟通辅助参考。',
  ]
    .filter(Boolean)
    .join('\n')

  const handleToggleShare = async () => {
    setSharing(true)
    try {
      const nextEnabled = !profile.shareEnabled
      const res = await api.toggleProfileShare(profile.id, nextEnabled)
      onShareUpdated(profile.id, res.shareSlug, res.shareEnabled)
      if (res.shareEnabled) {
        try {
          await navigator.clipboard.writeText(res.shareUrl)
          onNotify('已开启只读就诊分享链接并复制到剪贴板！')
        } catch {
          onNotify(`已开启分享链接：${res.shareUrl}`)
        }
      } else {
        onNotify('已关闭对外只读分享链接。')
      }
    } catch (err) {
      onNotify(err instanceof ApiError ? err.message : '切换分享状态失败')
    } finally {
      setSharing(false)
    }
  }

  return (
    <div className="cl-stack">
      <div className="cl-summary-actions no-print">
        <button type="button" className="cl-btn primary" onClick={() => window.print()}>
          <Printer size={15} /> 打印 / 存 1 页 PDF
        </button>
        <button
          type="button"
          className="cl-btn"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(plainSummaryText)
              onNotify('已复制结构化病历文本，可直接粘贴发给医生！')
            } catch {
              onNotify('复制失败，请长按正文复制。')
            }
          }}
        >
          <Copy size={15} /> 复制文本给医生
        </button>
        <button type="button" className="cl-btn" onClick={handleToggleShare} disabled={sharing}>
          <Share2 size={15} /> {profile.shareEnabled ? '关闭只读分享' : '生成就诊分享链接'}
        </button>
      </div>

      {shareUrl && (
        <div className="cl-share-pill no-print">
          <Link2 size={14} />
          <input type="text" readOnly value={shareUrl} />
          <button
            type="button"
            className="cl-btn compact primary"
            onClick={async () => {
              await navigator.clipboard.writeText(shareUrl).catch(() => {})
              onNotify('已复制只读病历链接（兽医/主治医生/上门喂猫师免登录即可查看）')
            }}
          >
            复制
          </button>
        </div>
      )}

      {/* Printable 1-Page Structured Medical Sheet */}
      <article className="cl-card cl-clinical-sheet">
        <header className="cl-sheet-head">
          <div>
            <span className="cl-sheet-kicker">CARELOOP 1-PAGE CLINICAL SUMMARY · {householdName}</span>
            <h2>
              {profile.avatarEmoji} {profile.name}
              <small>
                {kindLabel(profile.kind)}
                {profile.speciesLabel ? ` · ${profile.speciesLabel}` : ''}
              </small>
            </h2>
          </div>
          <FileText size={22} className="cl-accent-icon" />
        </header>

        <div className="cl-allergy-banner">
          <AlertTriangle size={16} />
          <div>
            <strong>过敏史与用药禁忌</strong>
            <p>{profile.allergies || '暂无已知药物或食物过敏记录'}</p>
          </div>
        </div>

        <div className="cl-sheet-meta-grid">
          <div>
            <span>慢病 / 既往病史</span>
            <strong>{profile.conditions || '暂无记录'}</strong>
          </div>
          <div>
            <span>常用医院 / 主治医生</span>
            <strong>{profile.doctorInfo || '未填写'}</strong>
          </div>
          <div>
            <span>紧急照护提示</span>
            <strong>{profile.emergencyNote || '无特殊紧急提示'}</strong>
          </div>
        </div>

        <section className="cl-sheet-block">
          <h3>当前在服药物与规律护理（{profileTasks.length} 项）</h3>
          {profileTasks.length === 0 ? (
            <p className="cl-muted">暂无进行中的用药/护理任务</p>
          ) : (
            <div className="cl-sheet-table">
              {profileTasks.map(t => (
                <div key={t.id} className="cl-sheet-row">
                  <div>
                    <strong>{t.title}</strong>
                    <small>
                      {t.dosage || '按计划'} · {t.scheduleType === 'daily' ? `每日 ${t.dueTime}` : `每 ${t.intervalDays} 天（下次 ${t.nextDueDate || '待定'}）`}
                    </small>
                  </div>
                  <span className="cl-sheet-right">
                    {t.todayCheckins.length > 0
                      ? `今日已打卡（${t.todayCheckins[0].actorName}）`
                      : t.lastCheckin
                        ? `上次 ${t.lastCheckin.localDate}`
                        : '尚无打卡'}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="cl-sheet-block">
          <h3>最新核心指标快照与异常标红</h3>
          {latestByMetric.length === 0 ? (
            <p className="cl-muted">暂无体征或化验单记录</p>
          ) : (
            <div className="cl-vital-mini-grid">
              {latestByMetric.map(v => (
                <div key={v.id} className={`cl-vital-mini is-${v.status}`}>
                  <span>{METRIC_MAP[v.metricKey]?.shortLabel || v.metricKey}</span>
                  <strong>
                    {v.value} <small>{v.unit}</small>
                  </strong>
                  <em>
                    {statusBadgeLabel(v.status)} · {v.recordedAt.slice(5, 10)}
                  </em>
                </div>
              ))}
            </div>
          )}
        </section>

        {abnormalVitals.length > 0 && (
          <section className="cl-sheet-block">
            <h3>近期异常指标明细（重点给医生查看）</h3>
            <div className="cl-sheet-table">
              {abnormalVitals.map(v => (
                <div key={v.id} className="cl-sheet-row">
                  <div>
                    <strong>
                      {METRIC_MAP[v.metricKey]?.label || v.metricKey}：{v.value} {v.unit}
                    </strong>
                    <small>
                      {v.recordedAt.slice(0, 16).replace('T', ' ')} · {sourceLabel(v.source)}
                      {v.note ? ` · ${v.note}` : ''}
                    </small>
                  </div>
                  <span className={`cl-status-pill is-${v.status}`}>{statusBadgeLabel(v.status)}</span>
                </div>
              ))}
            </div>
          </section>
        )}

        <footer className="cl-sheet-foot">
          生成时间：{new Date().toLocaleString('zh-CN')} · 由 CareLoop 宠家护汇总，仅供医疗问诊沟通辅助参考。
        </footer>
      </article>
    </div>
  )
}

export function PublicSharedSummaryView({
  data,
  onExit,
}: {
  data: SharedSummaryPayload
  onExit: () => void
}) {
  return (
    <div className="cl-shared-page">
      <div className="cl-shared-topbar no-print">
        <span>CareLoop 只读就诊病历摘要</span>
        <div style={{ display: 'flex', gap: 8 }}>
          <button type="button" className="cl-btn compact primary" onClick={() => window.print()}>
            <Printer size={13} /> 打印
          </button>
          <button type="button" className="cl-btn compact" onClick={onExit}>
            返回登录
          </button>
        </div>
      </div>

      <article className="cl-card cl-clinical-sheet">
        <header className="cl-sheet-head">
          <div>
            <span className="cl-sheet-kicker">
              READ-ONLY DOCTOR VIEW · {data.householdName} · 近7天用药依从率 {data.adherence7dPercent}%
            </span>
            <h2>
              {data.profile.avatarEmoji} {data.profile.name}
              <small>
                {kindLabel(data.profile.kind)}
                {data.profile.speciesLabel ? ` · ${data.profile.speciesLabel}` : ''}
              </small>
            </h2>
          </div>
        </header>

        <div className="cl-allergy-banner">
          <AlertTriangle size={16} />
          <div>
            <strong>过敏史与用药禁忌</strong>
            <p>{data.profile.allergies || '暂无已知过敏记录'}</p>
          </div>
        </div>

        <div className="cl-sheet-meta-grid">
          <div>
            <span>慢病 / 既往病史</span>
            <strong>{data.profile.conditions || '无'}</strong>
          </div>
          <div>
            <span>常用医院 / 医生</span>
            <strong>{data.profile.doctorInfo || '未填写'}</strong>
          </div>
          <div>
            <span>紧急说明</span>
            <strong>{data.profile.emergencyNote || '无'}</strong>
          </div>
        </div>

        <section className="cl-sheet-block">
          <h3>当前用药与护理（{data.activeTasks.length} 项）</h3>
          <div className="cl-sheet-table">
            {data.activeTasks.map((t, idx) => (
              <div key={idx} className="cl-sheet-row">
                <div>
                  <strong>{t.title}</strong>
                  <small>
                    {t.dosage || '按医嘱'} · {t.scheduleType === 'daily' ? `每日 ${t.dueTime}` : `周期性（下次 ${t.nextDueDate || '-'}）`}
                  </small>
                </div>
                <span className="cl-sheet-right">近7天打卡 {t.recentCheckins7d} 次</span>
              </div>
            ))}
          </div>
        </section>

        <section className="cl-sheet-block">
          <h3>最新核心体征</h3>
          <div className="cl-vital-mini-grid">
            {data.latestVitals.map(v => (
              <div key={v.id} className={`cl-vital-mini is-${v.status}`}>
                <span>{METRIC_MAP[v.metricKey]?.shortLabel || v.metricKey}</span>
                <strong>
                  {v.value} <small>{v.unit}</small>
                </strong>
                <em>{statusBadgeLabel(v.status)}</em>
              </div>
            ))}
          </div>
        </section>
      </article>
    </div>
  )
}
