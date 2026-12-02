import { useMemo, useState } from 'react'
import { evaluateVitalStatus, METRIC_MAP, sourceLabel, statusBadgeLabel } from '../clinicalRules'
import type { ProfileKind, VitalLog } from '../types'

type Props = {
  metricKey: string
  profileKind: ProfileKind
  logs: VitalLog[]
}

export function TrendChart({ metricKey, profileKind, logs }: Props) {
  const spec = METRIC_MAP[metricKey]
  const ordered = useMemo(
    () =>
      [...logs]
        .filter(l => l.metricKey === metricKey)
        .sort((a, b) => Date.parse(a.recordedAt) - Date.parse(b.recordedAt))
        .slice(-14),
    [logs, metricKey],
  )
  const [selectedId, setSelectedId] = useState<string | null>(null)

  if (!spec) return null

  const activeLog = ordered.find(l => l.id === selectedId) || ordered[ordered.length - 1] || null

  if (ordered.length === 0) {
    return (
      <div className="cl-chart-empty">
        <p>暂无「{spec.label}」历史记录</p>
        <small>
          参考正常区间：{spec.normalMin} – {spec.normalMax} {spec.unit} · {spec.wearableHint}
        </small>
      </div>
    )
  }

  const width = 340
  const height = 164
  const padL = 36
  const padR = 14
  const padT = 16
  const padB = 26
  const innerW = width - padL - padR
  const innerH = height - padT - padB

  const refMin = metricKey === 'temp_body' && (profileKind === 'pet_cat' || profileKind === 'pet_dog') ? 38.0 : spec.normalMin
  const refMax = metricKey === 'temp_body' && (profileKind === 'pet_cat' || profileKind === 'pet_dog') ? 39.2 : spec.normalMax

  const vals = ordered.map(l => l.value)
  const rawMin = Math.min(...vals, refMin)
  const rawMax = Math.max(...vals, refMax)
  const span = Math.max(0.5, rawMax - rawMin)
  const yMin = rawMin - span * 0.16
  const yMax = rawMax + span * 0.18

  const xOf = (idx: number) =>
    ordered.length === 1 ? padL + innerW / 2 : padL + (idx / (ordered.length - 1)) * innerW
  const yOf = (v: number) => padT + ((yMax - v) / (yMax - yMin)) * innerH

  const bandTop = Math.max(padT, Math.min(padT + innerH, yOf(refMax)))
  const bandBottom = Math.max(padT, Math.min(padT + innerH, yOf(refMin)))
  const bandHeight = Math.max(4, bandBottom - bandTop)

  const pathD = ordered
    .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${xOf(i).toFixed(1)} ${yOf(pt.value).toFixed(1)}`)
    .join(' ')

  const colorFor = (status: string) =>
    status === 'critical' ? '#D63B3E' : status === 'high' || status === 'low' ? '#C67A15' : '#1C6B5C'

  const fmtDate = (iso: string) => {
    const d = new Date(iso)
    if (Number.isNaN(d.getTime())) return iso.slice(5, 10)
    return `${d.getMonth() + 1}/${d.getDate()}`
  }

  return (
    <div className="cl-chart-card">
      <div className="cl-chart-head">
        <div>
          <strong>{spec.label}</strong>
          <span>
            正常范围 {refMin}–{refMax} {spec.unit}
          </span>
        </div>
        {activeLog && (
          <div className={`cl-status-pill is-${activeLog.status}`}>
            {activeLog.value} {activeLog.unit} · {statusBadgeLabel(evaluateVitalStatus(metricKey, activeLog.value, profileKind))}
          </div>
        )}
      </div>

      <svg className="cl-trend-svg" viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`${spec.label} 趋势图`}>
        {/* Shaded normal reference band */}
        <rect x={padL} y={bandTop} width={innerW} height={bandHeight} fill="rgba(28, 107, 92, 0.10)" rx="4" />
        <line x1={padL} y1={bandTop} x2={padL + innerW} y2={bandTop} stroke="rgba(28, 107, 92, 0.32)" strokeDasharray="3 3" />
        <line x1={padL} y1={bandBottom} x2={padL + innerW} y2={bandBottom} stroke="rgba(28, 107, 92, 0.32)" strokeDasharray="3 3" />

        {/* Y axis labels */}
        <text x={padL - 5} y={bandTop + 4} textAnchor="end" className="cl-svg-axis">
          {refMax}
        </text>
        <text x={padL - 5} y={bandBottom + 4} textAnchor="end" className="cl-svg-axis">
          {refMin}
        </text>

        {/* Trend polyline */}
        {ordered.length > 1 && (
          <path d={pathD} fill="none" stroke="#1C6B5C" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
        )}

        {/* Data points */}
        {ordered.map((pt, i) => {
          const cx = xOf(i)
          const cy = yOf(pt.value)
          const isSelected = activeLog?.id === pt.id
          const c = colorFor(pt.status)
          return (
            <g key={pt.id} onClick={() => setSelectedId(pt.id)} style={{ cursor: 'pointer' }}>
              {isSelected && <circle cx={cx} cy={cy} r={9} fill={c} opacity={0.18} />}
              <circle cx={cx} cy={cy} r={isSelected ? 5.2 : 4} fill={c} stroke="#FFFFFF" strokeWidth="1.8" />
              {(i === 0 || i === ordered.length - 1 || isSelected) && (
                <text x={cx} y={height - 6} textAnchor="middle" className="cl-svg-axis">
                  {fmtDate(pt.recordedAt)}
                </text>
              )}
            </g>
          )
        })}
      </svg>

      {activeLog && (
        <div className="cl-chart-foot">
          <span>
            {fmtDate(activeLog.recordedAt)} · {sourceLabel(activeLog.source)}
            {activeLog.deviceName ? `（${activeLog.deviceName}）` : ''}
          </span>
          {activeLog.note && <small>{activeLog.note}</small>}
        </div>
      )}
    </div>
  )
}
