import { useState, type FormEvent } from 'react'
import { Copy, LogOut, Plus, RefreshCw, Smartphone, Trash2, UserPlus, Users } from 'lucide-react'
import { api, ApiError } from '../api'
import { kindLabel } from '../clinicalRules'
import type { CareProfile, HouseholdInfo, ProfileKind, UserInfo, WorkspacePayload } from '../types'

type Props = {
  user: UserInfo
  household: HouseholdInfo
  profiles: CareProfile[]
  onWorkspace: (ws: WorkspacePayload) => void
  onLogout: () => Promise<void>
  onNotify: (msg: string) => void
}

export function FamilyTab({ user, household, profiles, onWorkspace, onLogout, onNotify }: Props) {
  const [joinCode, setJoinCode] = useState('')
  const [addingProfile, setAddingProfile] = useState(false)
  const [busy, setBusy] = useState(false)

  // New Profile Form
  const [kind, setKind] = useState<ProfileKind>('pet_cat')
  const [name, setName] = useState('')
  const [speciesLabel, setSpeciesLabel] = useState('')
  const [birthYear, setBirthYear] = useState('')
  const [allergies, setAllergies] = useState('')
  const [conditions, setConditions] = useState('')
  const [doctorInfo, setDoctorInfo] = useState('')

  const handleCopyInvite = async () => {
    try {
      await navigator.clipboard.writeText(household.inviteCode)
      onNotify(`已复制家庭邀请码 ${household.inviteCode}，家人注册后输入即可加入！`)
    } catch {
      onNotify(`家庭邀请码：${household.inviteCode}`)
    }
  }

  const handleRotateInvite = async () => {
    setBusy(true)
    try {
      const res = await api.rotateInvite()
      const ws = await api.workspace()
      onWorkspace(ws)
      onNotify(`邀请码已重置为 ${res.inviteCode}`)
    } catch (err) {
      onNotify(err instanceof ApiError ? err.message : '重置失败')
    } finally {
      setBusy(false)
    }
  }

  const handleJoin = async (e: FormEvent) => {
    e.preventDefault()
    if (!joinCode.trim()) return
    setBusy(true)
    try {
      const ws = await api.joinHousehold(joinCode.trim())
      onWorkspace(ws)
      setJoinCode('')
      onNotify(`已切换并加入家庭空间「${ws.household?.name}」！`)
    } catch (err) {
      onNotify(err instanceof ApiError ? err.message : '加入失败，请核对邀请码')
    } finally {
      setBusy(false)
    }
  }

  const handleAddProfile = async (e: FormEvent) => {
    e.preventDefault()
    if (!name.trim()) return
    setBusy(true)
    try {
      const emoji = kind === 'pet_cat' ? '🐱' : kind === 'pet_dog' ? '🐶' : kind === 'senior' ? '👴' : '🧒'
      const res = await api.createProfile({
        kind,
        name: name.trim(),
        speciesLabel: speciesLabel.trim(),
        birthYear: birthYear ? Number(birthYear) : null,
        avatarEmoji: emoji,
        allergies: allergies.trim(),
        conditions: conditions.trim(),
        doctorInfo: doctorInfo.trim(),
      })
      onWorkspace(res.workspace)
      setName('')
      setSpeciesLabel('')
      setBirthYear('')
      setAllergies('')
      setConditions('')
      setDoctorInfo('')
      setAddingProfile(false)
      onNotify(`已新建照护档案「${name.trim()}」`)
    } catch (err) {
      onNotify(err instanceof ApiError ? err.message : '创建档案失败')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="cl-stack">
      {/* 1. Account & Household Invite */}
      <section className="cl-card">
        <div className="cl-section-head">
          <div>
            <h2>{household.name}</h2>
            <p>
              当前账号：<strong>{user.displayName}</strong>（{user.email} · {household.role === 'admin' ? '管理员' : '家庭照护者'}）
            </p>
          </div>
          <button type="button" className="cl-btn compact" onClick={() => void onLogout()}>
            <LogOut size={14} /> 退出
          </button>
        </div>

        <div className="cl-invite-box">
          <div>
            <span>6 位家庭协同邀请码（全员账号制）</span>
            <strong className="cl-invite-code">{household.inviteCode}</strong>
          </div>
          <div style={{ display: 'flex', gap: 6 }}>
            <button type="button" className="cl-btn compact primary" onClick={handleCopyInvite}>
              <Copy size={13} /> 复制
            </button>
            {household.role === 'admin' && (
              <button type="button" className="cl-btn compact" onClick={handleRotateInvite} disabled={busy}>
                <RefreshCw size={13} /> 重置
              </button>
            )}
          </div>
        </div>

        <div className="cl-member-list">
          <div className="cl-sub-label">
            <Users size={14} /> 家庭成员（{household.members.length} 人已接入云端同步）
          </div>
          {household.members.map(m => (
            <div key={m.userId} className="cl-member-row">
              <div>
                <strong>{m.nickname || m.displayName}</strong>
                <small>{m.email}</small>
              </div>
              <span className="cl-tag">{m.role === 'admin' ? '管理员' : '照护成员'}</span>
            </div>
          ))}
        </div>

        <form onSubmit={handleJoin} className="cl-join-inline">
          <input
            type="text"
            placeholder="输入其他家庭的 6 位邀请码切换加入"
            value={joinCode}
            onChange={e => setJoinCode(e.target.value.toUpperCase())}
          />
          <button type="submit" className="cl-btn compact" disabled={busy || !joinCode.trim()}>
            <UserPlus size={14} /> 加入
          </button>
        </form>
      </section>

      {/* 2. Care Profiles Manager */}
      <section className="cl-card">
        <div className="cl-section-head">
          <div>
            <h2>照护对象档案（{profiles.length}）</h2>
            <p>支持多只猫狗、异地慢病父母与家庭成员共管</p>
          </div>
          <button type="button" className="cl-btn compact primary" onClick={() => setAddingProfile(v => !v)}>
            <Plus size={14} /> 新增对象
          </button>
        </div>

        {addingProfile && (
          <form onSubmit={handleAddProfile} className="cl-subcard cl-form">
            <div className="cl-form-grid2">
              <label className="cl-field">
                <span>对象类型</span>
                <select value={kind} onChange={e => setKind(e.target.value as ProfileKind)}>
                  <option value="pet_cat">🐱 猫咪</option>
                  <option value="pet_dog">🐶 狗狗</option>
                  <option value="senior">👴 异地父母 / 慢病长辈</option>
                  <option value="family">🧒 家庭成员 / 儿童</option>
                </select>
              </label>
              <label className="cl-field">
                <span>昵称 / 姓名</span>
                <input required placeholder="如：豆豆 / 爸爸" value={name} onChange={e => setName(e.target.value)} />
              </label>
            </div>
            <div className="cl-form-grid2">
              <label className="cl-field">
                <span>品种 / 说明</span>
                <input placeholder="如：金毛 8岁 / 68岁慢病" value={speciesLabel} onChange={e => setSpeciesLabel(e.target.value)} />
              </label>
              <label className="cl-field">
                <span>出生年份</span>
                <input type="number" placeholder="如 2018 或 1958" value={birthYear} onChange={e => setBirthYear(e.target.value)} />
              </label>
            </div>
            <label className="cl-field">
              <span>过敏史与用药禁忌（病历页红框高亮）</span>
              <input placeholder="如：青霉素过敏 / 禁喂葡萄、布洛芬" value={allergies} onChange={e => setAllergies(e.target.value)} />
            </label>
            <label className="cl-field">
              <span>慢病 / 既往病史</span>
              <input placeholder="如：高血压、早期慢性肾病" value={conditions} onChange={e => setConditions(e.target.value)} />
            </label>
            <label className="cl-field">
              <span>常用医院 / 医生电话</span>
              <input placeholder="如：瑞鹏张江院 / 华山医院心内科" value={doctorInfo} onChange={e => setDoctorInfo(e.target.value)} />
            </label>
            <div className="cl-btn-row">
              <button type="submit" className="cl-btn primary" disabled={busy}>
                保存档案
              </button>
              <button type="button" className="cl-btn" onClick={() => setAddingProfile(false)}>
                取消
              </button>
            </div>
          </form>
        )}

        <div className="cl-profile-cards">
          {profiles.map(p => (
            <div key={p.id} className="cl-profile-item">
              <div className="cl-profile-avatar">{p.avatarEmoji}</div>
              <div className="cl-profile-meta">
                <strong>
                  {p.name} <span className="cl-tag">{kindLabel(p.kind)}</span>
                </strong>
                <small>{p.speciesLabel || '标准健康档案'}</small>
                {p.allergies && <em className="cl-allergy-inline">⚠️ 禁忌：{p.allergies}</em>}
              </div>
              {profiles.length > 1 && (
                <button
                  type="button"
                  className="cl-icon-btn danger"
                  aria-label={`删除 ${p.name}`}
                  onClick={async () => {
                    if (!window.confirm(`确定删除「${p.name}」及其全部记录吗？`)) return
                    const ws = await api.deleteProfile(p.id)
                    onWorkspace(ws)
                    onNotify(`已删除「${p.name}」`)
                  }}
                >
                  <Trash2 size={15} />
                </button>
              )}
            </div>
          ))}
        </div>
      </section>

      {/* 3. Native iOS & Android App Packaging Status */}
      <section className="cl-card">
        <div className="cl-section-head">
          <div>
            <h2>iOS & Android 原生 App 打包信息</h2>
            <p>已内置 Capacitor 7 双端原生工程、权限声明与 GitHub 云端自动出包</p>
          </div>
          <Smartphone size={20} className="cl-accent-icon" />
        </div>
        <ul className="cl-native-list">
          <li>
            <strong>Android 原生工程（android/）</strong>：已声明 <code>POST_NOTIFICATIONS</code>、
            <code>SCHEDULE_EXACT_ALARM</code>、<code>BLUETOOTH_SCAN/CONNECT</code> 与 <strong>Health Connect</strong> 权限及 Kotlin/Java 原生桥接插件；GitHub Actions 每次推送自动编译可下载的 <code>.apk</code>。
          </li>
          <li>
            <strong>iOS 原生工程（ios/）</strong>：已配置 <code>Info.plist</code> 健康与蓝牙隐私说明、
            <code>Time-Sensitive</code> 通知与 <code>HealthKit</code> Swift 原生插件（<code>HealthSyncPlugin.swift</code>），在 macOS Xcode 中签入 Apple 开发者账号即可安装真机或提交 TestFlight。
          </li>
        </ul>
      </section>
    </div>
  )
}
