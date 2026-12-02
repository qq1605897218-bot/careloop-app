import { useState, type FormEvent } from 'react'
import { Eye, HeartPulse, KeyRound, ShieldCheck, Smartphone, Users, Watch } from 'lucide-react'
import { api, ApiError } from '../api'
import type { WorkspacePayload } from '../types'

type Props = {
  onSuccess: (workspace: WorkspacePayload) => void
}

export function AuthGate({ onSuccess }: Props) {
  const [mode, setMode] = useState<'register' | 'login'>('register')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [householdName, setHouseholdName] = useState('')
  const [inviteCode, setInviteCode] = useState('')
  const [joinMode, setJoinMode] = useState(false)
  const [loading, setLoading] = useState(false)
  const [demoLoading, setDemoLoading] = useState(false)
  const [error, setError] = useState('')

  const handleDemoEnter = async () => {
    setError('')
    setDemoLoading(true)
    try {
      const ws = await api.demoLogin()
      onSuccess(ws)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '进入示范预览失败，请稍后重试。')
    } finally {
      setDemoLoading(false)
    }
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setError('')
    setLoading(true)
    try {
      const ws =
        mode === 'register'
          ? await api.register({
              email,
              password,
              displayName: displayName || email.split('@')[0] || '家庭照护者',
              householdName: joinMode ? undefined : householdName || undefined,
              inviteCode: joinMode ? inviteCode : undefined,
            })
          : await api.login({ email, password })
      onSuccess(ws)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '连接云端失败，请检查网络。')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="cl-auth-wrap">
      <div className="cl-auth-hero">
        <div className="cl-brand-badge">
          <HeartPulse size={24} />
        </div>
        <h1>CareLoop 宠家护</h1>
        <p>iOS / Android 家庭与宠物健康协同 App · 全员账号制云端同步</p>

        <div className="cl-auth-highlights">
          <div>
            <ShieldCheck size={15} />
            <span>4 小时防重喂安全锁</span>
          </div>
          <div>
            <Watch size={15} />
            <span>手环 / 蓝牙血压计 / 健康中枢</span>
          </div>
          <div>
            <Users size={15} />
            <span>超时未喂自动通知全家人</span>
          </div>
          <div>
            <Smartphone size={15} />
            <span>原生系统闹钟 + 1 页纸病历</span>
          </div>
        </div>
      </div>

      <div className="cl-card cl-auth-card">
        <button
          type="button"
          className="cl-demo-banner-btn"
          onClick={handleDemoEnter}
          disabled={demoLoading || loading}
        >
          <Eye size={17} />
          <div>
            <strong>{demoLoading ? '正在进入示范空间…' : '👀 一键免填表预览全部界面（示范管理员）'}</strong>
            <small>直接查看防重喂锁、指标标红、手环蓝牙与 1 页纸病历</small>
          </div>
        </button>

        <div className="cl-divider">
          <span>或使用邮箱账号登录 / 注册（总管理员邮箱自动解锁全库后台）</span>
        </div>

        <div className="cl-segmented" role="tablist">
          <span
            className="cl-seg-thumb"
            style={{ width: 'calc(50% - 4px)', transform: `translateX(${mode === 'register' ? 0 : 100}%)` }}
          />
          <button
            type="button"
            className={mode === 'register' ? 'active' : ''}
            onClick={() => {
              setMode('register')
              setError('')
            }}
          >
            创建 / 加入家庭
          </button>
          <button
            type="button"
            className={mode === 'login' ? 'active' : ''}
            onClick={() => {
              setMode('login')
              setError('')
            }}
          >
            已有账号登录
          </button>
        </div>

        <form onSubmit={handleSubmit} className="cl-form">
          <label className="cl-field">
            <span>邮箱账号</span>
            <input
              type="email"
              required
              autoComplete="email"
              placeholder="name@example.com"
              value={email}
              onChange={e => setEmail(e.target.value)}
            />
          </label>

          <label className="cl-field">
            <span>密码（至少 6 位）</span>
            <input
              type="password"
              required
              minLength={6}
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              placeholder="输入登录密码"
              value={password}
              onChange={e => setPassword(e.target.value)}
            />
          </label>

          {mode === 'register' && (
            <>
              <label className="cl-field">
                <span>你在家里的称呼（打卡时显示给家人）</span>
                <input
                  type="text"
                  required
                  placeholder="如：爸爸 / 老婆 / 姐姐"
                  value={displayName}
                  onChange={e => setDisplayName(e.target.value)}
                />
              </label>

              <div className="cl-join-switch">
                <button
                  type="button"
                  className={!joinMode ? 'active' : ''}
                  onClick={() => setJoinMode(false)}
                >
                  新建我的家庭空间
                </button>
                <button
                  type="button"
                  className={joinMode ? 'active' : ''}
                  onClick={() => setJoinMode(true)}
                >
                  我有 6 位家庭邀请码
                </button>
              </div>

              {joinMode ? (
                <label className="cl-field">
                  <span>6 位家庭邀请码</span>
                  <input
                    type="text"
                    required
                    maxLength={8}
                    placeholder="向家庭管理员获取，如 A7K9M2"
                    value={inviteCode}
                    onChange={e => setInviteCode(e.target.value.toUpperCase())}
                  />
                </label>
              ) : (
                <label className="cl-field">
                  <span>家庭空间名称（选填）</span>
                  <input
                    type="text"
                    placeholder="如：糯米与爸妈的健康本（将预置示范档案，可随时修改）"
                    value={householdName}
                    onChange={e => setHouseholdName(e.target.value)}
                  />
                </label>
              )}
            </>
          )}

          {error && <div className="cl-error-box">{error}</div>}

          <button type="submit" className="cl-btn primary full" disabled={loading}>
            <KeyRound size={16} />
            {loading
              ? '正在安全验证…'
              : mode === 'register'
                ? joinMode
                  ? '注册并加入家庭空间'
                  : '注册并开启家庭健康本'
                : '登录家庭空间'}
          </button>
        </form>

        <p className="cl-disclaimer-mini">
          全员邮箱账号制 · PBKDF2 加密存储于 Cloudflare APAC 节点。本应用仅用于家庭健康记录与用药提醒，不构成医疗诊断建议。
        </p>
      </div>
    </div>
  )
}
