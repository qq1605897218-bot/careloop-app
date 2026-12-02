import type { AdminOverviewPayload, DoubleDoseConflict, SharedSummaryPayload, WorkspacePayload } from './types'

const DEFAULT_WORKERS_API = 'https://careloop.roomfit-lab.workers.dev'
const TOKEN_KEY = 'careloop.session.token.v1'

export function resolveApiBase(): string {
  const envBase = (import.meta as unknown as { env?: Record<string, string | undefined> }).env?.VITE_API_BASE
  if (envBase && envBase.trim()) return envBase.trim().replace(/\/+$/, '')
  if (typeof window === 'undefined') return DEFAULT_WORKERS_API
  const host = window.location.hostname
  const proto = window.location.protocol
  // Same-origin when running on Workers or local wrangler dev (port 8789)
  if (host.endsWith('.workers.dev')) return ''
  if ((host === '127.0.0.1' || host === 'localhost') && window.location.port === '8789') return ''
  // Capacitor native iOS / Android WebView always talks to deployed Cloudflare Workers API
  if (proto === 'capacitor:' || host === 'localhost' || host.endsWith('github.io')) {
    return DEFAULT_WORKERS_API
  }
  return DEFAULT_WORKERS_API
}

export function getToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY)
  } catch {
    return null
  }
}

export function setToken(token: string | null) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token)
    else localStorage.removeItem(TOKEN_KEY)
  } catch {
    /* ignore storage disabled */
  }
}

export class ApiError extends Error {
  status: number
  data?: Record<string, unknown>
  constructor(status: number, message: string, data?: Record<string, unknown>) {
    super(message)
    this.status = status
    this.data = data
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const base = resolveApiBase()
  const headers = new Headers(init.headers)
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json')
  }
  const token = getToken()
  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`)
  }
  const resp = await fetch(`${base}${path}`, {
    ...init,
    headers,
    credentials: base === '' ? 'same-origin' : 'omit',
  })
  const data = (await resp.json().catch(() => ({}))) as Record<string, unknown>
  if (!resp.ok) {
    throw new ApiError(resp.status, String(data.error || '请求失败，请检查网络连接。'), data)
  }
  return data as T
}

export const api = {
  workspace: () => request<WorkspacePayload>('/api/workspace'),

  register: async (payload: {
    email: string
    password: string
    displayName: string
    householdName?: string
    inviteCode?: string
  }) => {
    const res = await request<WorkspacePayload & { token: string }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    })
    setToken(res.token)
    return res
  },

  login: async (payload: { email: string; password: string }) => {
    const res = await request<WorkspacePayload & { token: string }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    })
    setToken(res.token)
    return res
  },

  logout: async () => {
    try {
      await request('/api/auth/logout', { method: 'POST' })
    } finally {
      setToken(null)
    }
  },

  demoLogin: async () => {
    const res = await request<WorkspacePayload & { token: string }>('/api/auth/demo', {
      method: 'POST',
    })
    setToken(res.token)
    return res
  },

  adminOverview: () => request<AdminOverviewPayload>('/api/admin/overview'),

  joinHousehold: (inviteCode: string) =>
    request<WorkspacePayload>('/api/household/join', {
      method: 'POST',
      body: JSON.stringify({ inviteCode }),
    }),

  rotateInvite: () =>
    request<{ inviteCode: string }>('/api/household/invite/rotate', {
      method: 'POST',
    }),

  updateHouseholdSettings: (payload: {
    name?: string
    overdueMinutes?: number
    webhookUrl?: string
    webhookPlatform?: string
    webhookEnabled?: boolean
  }) =>
    request<WorkspacePayload>('/api/household/settings', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  testWebhook: () =>
    request<{ ok: boolean; httpStatus: number }>('/api/household/webhook/test', {
      method: 'POST',
    }),

  createProfile: (payload: {
    kind: string
    name: string
    speciesLabel: string
    birthYear?: number | null
    gender?: string
    avatarEmoji?: string
    weightBaselineKg?: number | null
    allergies?: string
    conditions?: string
    doctorInfo?: string
    emergencyNote?: string
  }) =>
    request<{ id: string; workspace: WorkspacePayload }>('/api/profiles', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  deleteProfile: (profileId: string) =>
    request<WorkspacePayload>(`/api/profiles/${profileId}`, { method: 'DELETE' }),

  toggleProfileShare: (profileId: string, enabled: boolean) =>
    request<{ shareSlug: string; shareEnabled: boolean; shareUrl: string }>(`/api/profiles/${profileId}/share`, {
      method: 'POST',
      body: JSON.stringify({ enabled }),
    }),

  getSharedSummary: (slug: string) => request<SharedSummaryPayload>(`/api/share/${slug}`),

  createTask: (payload: {
    profileId: string
    title: string
    category: string
    dosage: string
    scheduleType: string
    slotLabel: string
    dueTime: string
    intervalDays?: number | null
    nextDueDate?: string | null
    guardHours: number
    stockRemaining?: number | null
    stockUnit?: string
    stockAlertThreshold?: number
    notes?: string
  }) =>
    request<{ id: string; workspace: WorkspacePayload }>('/api/tasks', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  deleteTask: (taskId: string) =>
    request<WorkspacePayload>(`/api/tasks/${taskId}`, { method: 'DELETE' }),

  checkinTask: (taskId: string, doseNote = '', force = false) =>
    request<{ checkinId: string; workspace: WorkspacePayload }>(`/api/tasks/${taskId}/checkin`, {
      method: 'POST',
      body: JSON.stringify({ doseNote, force }),
    }),

  undoCheckin: (checkinId: string) =>
    request<WorkspacePayload>(`/api/checkins/${checkinId}`, { method: 'DELETE' }),

  recordVital: (payload: {
    profileId: string
    metricKey: string
    value: number
    unit?: string
    source?: string
    deviceName?: string
    note?: string
    recordedAt?: string
  }) =>
    request<{ id: string; status: string; workspace: WorkspacePayload }>('/api/vitals', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  deleteVital: (vitalId: string) =>
    request<WorkspacePayload>(`/api/vitals/${vitalId}`, { method: 'DELETE' }),

  createDeviceToken: (label: string) =>
    request<{ id: string; rawToken: string; workspace: WorkspacePayload }>('/api/device-tokens', {
      method: 'POST',
      body: JSON.stringify({ label }),
    }),

  deleteDeviceToken: (tokenId: string) =>
    request<WorkspacePayload>(`/api/device-tokens/${tokenId}`, { method: 'DELETE' }),
}

export function isDoubleDoseError(err: unknown): err is ApiError & { data: DoubleDoseConflict } {
  return err instanceof ApiError && err.status === 409 && err.data?.code === 'DOUBLE_DOSE_GUARD'
}
