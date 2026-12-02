// CareLoop (宠家护) — Cloudflare Workers + APAC D1 Backend
// Uses generated Env binding types from worker-configuration.d.ts (`wrangler types`).

const SESSION_COOKIE = 'cl_session'
const SESSION_DAYS = 30
const SESSION_MAX_AGE = SESSION_DAYS * 24 * 60 * 60
const PBKDF2_ITERATIONS = 100_000
const MAX_BODY_BYTES = 65_536

type UserRow = {
  id: string
  email: string
  display_name: string
  password_hash: string
  created_at: string
  last_login_at: string | null
}

type HouseholdRow = {
  id: string
  name: string
  invite_code: string
  calendar_token: string
  timezone: string
  overdue_minutes: number
  webhook_url: string
  webhook_platform: string
  webhook_enabled: number
  created_by: string
  created_at: string
  updated_at: string
}

type MemberRow = {
  household_id: string
  user_id: string
  role: string
  nickname: string
  joined_at: string
  email: string
  display_name: string
}

type ProfileRow = {
  id: string
  household_id: string
  kind: string
  name: string
  species_label: string
  birth_year: number | null
  gender: string
  avatar_emoji: string
  weight_baseline_kg: number | null
  allergies: string
  conditions: string
  doctor_info: string
  emergency_note: string
  share_slug: string | null
  share_enabled: number
  created_at: string
  updated_at: string
}

type TaskRow = {
  id: string
  household_id: string
  profile_id: string
  title: string
  category: string
  dosage: string
  schedule_type: string
  slot_label: string
  due_time: string
  interval_days: number | null
  next_due_date: string | null
  guard_hours: number
  stock_remaining: number | null
  stock_unit: string
  stock_alert_threshold: number
  notes: string
  is_active: number
  created_at: string
  updated_at: string
}

type CheckinRow = {
  id: string
  household_id: string
  task_id: string
  profile_id: string
  actor_user_id: string
  actor_name: string
  local_date: string
  checked_at: string
  dose_note: string
  forced_override: number
  created_at: string
}

type VitalRow = {
  id: string
  household_id: string
  profile_id: string
  metric_key: string
  value: number
  unit: string
  status: string
  source: string
  device_name: string
  note: string
  recorded_at: string
  recorded_by_name: string
  created_at: string
}

type DeviceTokenRow = {
  id: string
  household_id: string
  user_id: string
  label: string
  token_prefix: string
  last_used_at: string | null
  created_at: string
}

class HttpError extends Error {
  status: number
  payload?: Record<string, unknown>
  constructor(status: number, message: string, payload?: Record<string, unknown>) {
    super(message)
    this.status = status
    this.payload = payload
  }
}

// ============================================================================
// Clinical Reference Evaluation (Server-Authoritative)
// ============================================================================

type Threshold = {
  unit: string
  min: number
  max: number
  critLow?: number
  critHigh?: number
}

const METRIC_THRESHOLDS: Record<string, Threshold> = {
  weight_cat: { unit: 'kg', min: 3.0, max: 6.5, critLow: 2.2, critHigh: 8.5 },
  weight_dog: { unit: 'kg', min: 4.0, max: 32.0, critLow: 2.0, critHigh: 45.0 },
  weight_human: { unit: 'kg', min: 45, max: 80, critLow: 38, critHigh: 105 },
  crea_pet: { unit: 'μmol/L', min: 50, max: 160, critHigh: 250 },
  bun_pet: { unit: 'mmol/L', min: 3.6, max: 11.8, critHigh: 18.0 },
  sdma_pet: { unit: 'μg/dL', min: 1, max: 14, critHigh: 20 },
  alt_pet: { unit: 'U/L', min: 12, max: 110, critHigh: 220 },
  bp_sys: { unit: 'mmHg', min: 90, max: 135, critLow: 80, critHigh: 160 },
  bp_dia: { unit: 'mmHg', min: 60, max: 85, critLow: 50, critHigh: 100 },
  glucose_fasting: { unit: 'mmol/L', min: 3.9, max: 6.1, critLow: 3.3, critHigh: 11.1 },
  glucose_post: { unit: 'mmol/L', min: 4.4, max: 7.8, critLow: 3.5, critHigh: 13.9 },
  heart_rate: { unit: 'bpm', min: 55, max: 100, critLow: 45, critHigh: 125 },
  spo2: { unit: '%', min: 95, max: 100, critLow: 90 },
  crea_human: { unit: 'μmol/L', min: 44, max: 106, critHigh: 150 },
  temp_body: { unit: '°C', min: 36.0, max: 37.3, critLow: 35.0, critHigh: 39.0 },
}

const METRIC_LABELS: Record<string, string> = {
  weight_cat: '猫咪体重',
  weight_dog: '狗狗体重',
  weight_human: '体重',
  crea_pet: '肌酐 CREA',
  bun_pet: '尿素氮 BUN',
  sdma_pet: 'SDMA',
  alt_pet: 'ALT 肝酶',
  bp_sys: '收缩压(高压)',
  bp_dia: '舒张压(低压)',
  glucose_fasting: '空腹血糖',
  glucose_post: '餐后2h血糖',
  heart_rate: '静息心率',
  spo2: '血氧 SpO2',
  crea_human: '血肌酐',
  temp_body: '体温',
}

function evaluateStatus(metricKey: string, value: number, profileKind: string): string {
  if (metricKey === 'temp_body' && (profileKind === 'pet_cat' || profileKind === 'pet_dog')) {
    if (value < 37.2 || value >= 40.0) return 'critical'
    if (value < 38.0) return 'low'
    if (value > 39.2) return 'high'
    return 'normal'
  }
  const t = METRIC_THRESHOLDS[metricKey]
  if (!t) return 'normal'
  if (t.critHigh !== undefined && value >= t.critHigh) return 'critical'
  if (t.critLow !== undefined && value <= t.critLow) return 'critical'
  if (value > t.max) return 'high'
  if (value < t.min) return 'low'
  return 'normal'
}

// ============================================================================
// Web Crypto Helpers (PBKDF2 + Constant-Time Equal + Secure Tokens)
// ============================================================================

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('')
}

function hexToBytes(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length / 2)
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16)
  }
  return out
}

function randomHex(byteLen: number): string {
  const buf = new Uint8Array(byteLen)
  crypto.getRandomValues(buf)
  return bytesToHex(buf)
}

function randomCode(len: number, alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'): string {
  const buf = new Uint8Array(len)
  crypto.getRandomValues(buf)
  let out = ''
  for (let i = 0; i < len; i++) out += alphabet[buf[i] % alphabet.length]
  return out
}

async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input))
  return bytesToHex(new Uint8Array(digest))
}

function timingSafeEqualBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i]
  return diff === 0
}

async function hashPassword(password: string): Promise<string> {
  const salt = new Uint8Array(16)
  crypto.getRandomValues(salt)
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits'])
  const derived = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations: PBKDF2_ITERATIONS },
    key,
    256,
  )
  return `pbkdf2$${PBKDF2_ITERATIONS}$${bytesToHex(salt)}$${bytesToHex(new Uint8Array(derived))}`
}

async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split('$')
  if (parts.length !== 4 || parts[0] !== 'pbkdf2') return false
  const iterations = Number(parts[1])
  if (!Number.isFinite(iterations) || iterations < 10_000) return false
  const salt = hexToBytes(parts[2])
  const expected = hexToBytes(parts[3])
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits'])
  const derived = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
    key,
    expected.length * 8,
  )
  return timingSafeEqualBytes(new Uint8Array(derived), expected)
}

// ============================================================================
// Timezone & HTTP Utilities
// ============================================================================

function getLocalDateParts(date: Date, timezone = 'Asia/Shanghai'): {
  dateStr: string
  timeHm: string
  minutesOfDay: number
} {
  try {
    const dtf = new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    })
    const parts = Object.fromEntries(dtf.formatToParts(date).map(p => [p.type, p.value]))
    const h = Number(parts.hour === '24' ? '0' : parts.hour)
    const m = Number(parts.minute)
    const hh = String(h).padStart(2, '0')
    const mm = String(m).padStart(2, '0')
    return {
      dateStr: `${parts.year}-${parts.month}-${parts.day}`,
      timeHm: `${hh}:${mm}`,
      minutesOfDay: h * 60 + m,
    }
  } catch {
    // Fallback UTC+8
    const shifted = new Date(date.getTime() + 8 * 3600_000)
    const iso = shifted.toISOString()
    const hh = Number(iso.slice(11, 13))
    const mm = Number(iso.slice(14, 16))
    return {
      dateStr: iso.slice(0, 10),
      timeHm: iso.slice(11, 16),
      minutesOfDay: hh * 60 + mm,
    }
  }
}

function addDaysYmd(ymd: string, days: number): string {
  const dt = new Date(`${ymd}T00:00:00Z`)
  dt.setUTCDate(dt.getUTCDate() + days)
  return dt.toISOString().slice(0, 10)
}

function parseMinutesHm(hm: string): number {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hm.trim())
  if (!m) return 8 * 60
  return Math.min(23, Number(m[1])) * 60 + Math.min(59, Number(m[2]))
}

function getCorsHeaders(request: Request, env: Env): Record<string, string> {
  const origin = request.headers.get('Origin') || ''
  const allowed = (env.ALLOWED_ORIGINS || '')
    .split(',')
    .map(s => s.trim())
    .filter(Boolean)
  const headers: Record<string, string> = {
    Vary: 'Origin',
  }
  if (origin && allowed.includes(origin)) {
    headers['Access-Control-Allow-Origin'] = origin
    headers['Access-Control-Allow-Credentials'] = 'true'
    headers['Access-Control-Allow-Methods'] = 'GET,POST,PATCH,DELETE,OPTIONS'
    headers['Access-Control-Allow-Headers'] = 'Content-Type,Authorization'
    headers['Access-Control-Max-Age'] = '86400'
  }
  return headers
}

function jsonResponse(
  data: unknown,
  status: number,
  corsHeaders: Record<string, string>,
  extraHeaders?: Record<string, string>,
): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...corsHeaders,
      ...(extraHeaders || {}),
    },
  })
}

async function readJsonBody<T>(request: Request, maxBytes = MAX_BODY_BYTES): Promise<T> {
  const lenHeader = request.headers.get('Content-Length')
  if (lenHeader && Number(lenHeader) > maxBytes) {
    throw new HttpError(413, '请求体过大，请精简后再提交。')
  }
  const reader = request.body?.getReader()
  if (!reader) return {} as T
  const chunks: Uint8Array[] = []
  let total = 0
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.byteLength
    if (total > maxBytes) {
      await reader.cancel()
      throw new HttpError(413, '请求体超出限制。')
    }
    chunks.push(value)
  }
  const merged = new Uint8Array(total)
  let offset = 0
  for (const c of chunks) {
    merged.set(c, offset)
    offset += c.byteLength
  }
  const raw = new TextDecoder().decode(merged).trim()
  if (!raw) return {} as T
  try {
    return JSON.parse(raw) as T
  } catch {
    throw new HttpError(400, 'JSON 格式不正确。')
  }
}

function parseCookies(cookieHeader: string | null): Record<string, string> {
  const out: Record<string, string> = {}
  if (!cookieHeader) return out
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=')
    if (idx < 1) continue
    out[part.slice(0, idx).trim()] = decodeURIComponent(part.slice(idx + 1).trim())
  }
  return out
}

function buildSessionCookie(token: string, request: Request, maxAge = SESSION_MAX_AGE): string {
  const isHttps = new URL(request.url).protocol === 'https:'
  const parts = [
    `${SESSION_COOKIE}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAge}`,
  ]
  if (isHttps) parts.push('Secure')
  return parts.join('; ')
}

function sanitizeWebhookUrl(url: string): string {
  const trimmed = url.trim()
  if (!trimmed) return ''
  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol !== 'https:') throw new Error('HTTPS only')
    const host = parsed.hostname.toLowerCase()
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.endsWith('.local')
    ) {
      throw new Error('Private host blocked')
    }
    return parsed.toString()
  } catch {
    throw new HttpError(400, 'Webhook 地址必须为合法的公网 HTTPS 链接。')
  }
}

async function dispatchWebhook(
  platform: string,
  webhookUrl: string,
  title: string,
  bodyText: string,
): Promise<{ ok: boolean; status: number }> {
  if (!webhookUrl) return { ok: false, status: 0 }
  try {
    let targetUrl = webhookUrl
    let payload: Record<string, unknown>
    if (platform === 'feishu') {
      payload = { msg_type: 'text', content: { text: `【CareLoop 宠家护】${title}\n${bodyText}` } }
    } else if (platform === 'dingtalk') {
      payload = { msgtype: 'text', text: { content: `【CareLoop 宠家护】${title}\n${bodyText}` } }
    } else if (platform === 'wecom') {
      payload = { msgtype: 'text', text: { content: `【CareLoop 宠家护】${title}\n${bodyText}` } }
    } else if (platform === 'bark') {
      // Bark supports POST JSON directly to https://api.day.app/<device_key>
      payload = { title: `CareLoop · ${title}`, body: bodyText, group: 'CareLoop', sound: 'alarm' }
    } else {
      payload = { app: 'CareLoop', title, message: bodyText, timestamp: new Date().toISOString() }
    }
    const resp = await fetch(targetUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify(payload),
    })
    return { ok: resp.ok, status: resp.status }
  } catch (err) {
    console.error(JSON.stringify({ event: 'webhook_dispatch_error', error: String(err) }))
    return { ok: false, status: 0 }
  }
}

// ============================================================================
// Auth & Household Context Helpers
// ============================================================================

async function authenticateUser(request: Request, env: Env): Promise<UserRow | null> {
  const authHeader = request.headers.get('Authorization') || ''
  let rawToken = ''
  if (authHeader.startsWith('Bearer ')) {
    rawToken = authHeader.slice(7).trim()
  } else {
    const cookies = parseCookies(request.headers.get('Cookie'))
    rawToken = cookies[SESSION_COOKIE] || ''
  }
  if (!rawToken || rawToken.startsWith('cld_')) return null
  const tokenHash = await sha256Hex(rawToken)
  const row = await env.DB.prepare(
    `SELECT u.id, u.email, u.display_name, u.password_hash, u.created_at, u.last_login_at
     FROM sessions s
     JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = ? AND datetime(s.expires_at) > datetime('now')
     LIMIT 1`,
  )
    .bind(tokenHash)
    .first<UserRow>()
  return row || null
}

async function createSession(env: Env, userId: string, userAgent: string): Promise<string> {
  const rawToken = `cls_${randomHex(32)}`
  const tokenHash = await sha256Hex(rawToken)
  const expiresAt = new Date(Date.now() + SESSION_MAX_AGE * 1000).toISOString().replace('T', ' ').slice(0, 19)
  await env.DB.prepare(
    `INSERT INTO sessions (id, user_id, token_hash, user_agent, expires_at) VALUES (?, ?, ?, ?, ?)`,
  )
    .bind(crypto.randomUUID(), userId, tokenHash, userAgent.slice(0, 200), expiresAt)
    .run()
  return rawToken
}

async function getActiveHouseholdForUser(
  env: Env,
  userId: string,
): Promise<{ household: HouseholdRow; role: 'admin' | 'caregiver' } | null> {
  const row = await env.DB.prepare(
    `SELECT h.*, hm.role as member_role
     FROM household_members hm
     JOIN households h ON h.id = hm.household_id
     WHERE hm.user_id = ?
     ORDER BY hm.joined_at DESC
     LIMIT 1`,
  )
    .bind(userId)
    .first<HouseholdRow & { member_role: string }>()
  if (!row) return null
  const role: 'admin' | 'caregiver' = row.member_role === 'admin' ? 'admin' : 'caregiver'
  return { household: row, role }
}

async function requireAuthHousehold(request: Request, env: Env) {
  const user = await authenticateUser(request, env)
  if (!user) throw new HttpError(401, '请先登录家庭账号。')
  const hh = await getActiveHouseholdForUser(env, user.id)
  if (!hh) throw new HttpError(404, '当前账号尚未加入家庭空间。')
  return { user, household: hh.household, role: hh.role }
}

// ============================================================================
// Starter Family Seeding (Makes First Launch Immediately Useful & Editable)
// ============================================================================

async function seedStarterFamilyData(env: Env, householdId: string, actorUserId: string, actorName: string) {
  const now = new Date()
  const { dateStr } = getLocalDateParts(now, 'Asia/Shanghai')
  const dayOffset = (d: number) => addDaysYmd(dateStr, d)

  const catId = crypto.randomUUID()
  const momId = crypto.randomUUID()

  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO care_profiles (id, household_id, kind, name, species_label, birth_year, gender, avatar_emoji, weight_baseline_kg, allergies, conditions, doctor_info, emergency_note)
       VALUES (?, ?, 'pet_cat', '糯米', '布偶猫 · 11岁已绝育', 2015, '母', '🐱', 4.4, '对鸡肉冻干轻度软便，禁喂百合/葡萄/布洛芬', 'IRIS 2期早期慢性肾病、轻度牙结石', '瑞鹏宠物医院（张江店）· 陈医生 021-5080XXXX', '每季度复查 SDMA + 肌酐 + 尿检；饮水量下降超过1天立即就医')`,
    ).bind(catId, householdId),
    env.DB.prepare(
      `INSERT INTO care_profiles (id, household_id, kind, name, species_label, birth_year, gender, avatar_emoji, weight_baseline_kg, allergies, conditions, doctor_info, emergency_note)
       VALUES (?, ?, 'senior', '妈妈（李阿姨）', '异地长辈 · 64岁', 1962, '女', '👵', 58.5, '青霉素皮试阳性（严禁使用青霉素类抗生素）', '原发性高血压（2级）、空腹血糖受损', '华山医院心内科门诊 · 季度随访', '收缩压持续 ≥160 mmHg 或头晕胸闷时，立即联系家人并就近急诊')`,
    ).bind(momId, householdId),
  ])

  const taskCatMedAm = crypto.randomUUID()
  const taskCatMedPm = crypto.randomUUID()
  const taskCatDeworm = crypto.randomUUID()
  const taskMomBpAm = crypto.randomUUID()
  const taskMomMeasure = crypto.randomUUID()

  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO care_tasks (id, household_id, profile_id, title, category, dosage, schedule_type, slot_label, due_time, guard_hours, stock_remaining, stock_unit, stock_alert_threshold, notes)
       VALUES (?, ?, ?, '肾康宝护肾片（早）', 'medication', '半粒 · 混主食罐头', 'daily', 'morning', '08:30', 4, 18, '粒', 6, '喂完确认全部吃下，4小时内严禁家人重复给药')`,
    ).bind(taskCatMedAm, householdId, catId),
    env.DB.prepare(
      `INSERT INTO care_tasks (id, household_id, profile_id, title, category, dosage, schedule_type, slot_label, due_time, guard_hours, stock_remaining, stock_unit, stock_alert_threshold, notes)
       VALUES (?, ?, ?, '益生菌 + 补水冻干汤（晚）', 'care', '1袋 + 40ml温水', 'daily', 'evening', '20:00', 4, 5, '袋', 7, '余量已不足 7 天，记得补货')`,
    ).bind(taskCatMedPm, householdId, catId),
    env.DB.prepare(
      `INSERT INTO care_tasks (id, household_id, profile_id, title, category, dosage, schedule_type, slot_label, due_time, interval_days, next_due_date, guard_hours, stock_remaining, stock_unit, stock_alert_threshold, notes)
       VALUES (?, ?, ?, '大宠爱体外驱虫', 'deworm', '1支 · 滴颈后皮肤', 'periodic', 'periodic', '10:00', 30, ?, 24, 2, '支', 1, '滴后24小时内不洗澡、避免互舔')`,
    ).bind(taskCatDeworm, householdId, catId, dayOffset(5)),
    env.DB.prepare(
      `INSERT INTO care_tasks (id, household_id, profile_id, title, category, dosage, schedule_type, slot_label, due_time, guard_hours, stock_remaining, stock_unit, stock_alert_threshold, notes)
       VALUES (?, ?, ?, '氨氯地平降压片（晨服）', 'medication', '5mg · 1片温水送服', 'daily', 'morning', '08:00', 6, 12, '片', 7, '不可重复服用；若血压低于 100/60 先联系子女')`,
    ).bind(taskMomBpAm, householdId, momId),
    env.DB.prepare(
      `INSERT INTO care_tasks (id, household_id, profile_id, title, category, dosage, schedule_type, slot_label, due_time, guard_hours, stock_remaining, stock_unit, stock_alert_threshold, notes)
       VALUES (?, ?, ?, '晚间静坐测血压（蓝牙同步）', 'measurement', '静坐5分钟后测左手臂', 'daily', 'evening', '20:30', 2, NULL, '次', 0, '使用欧姆龙蓝牙血压计或手环同步，超标自动通知子女')`,
    ).bind(taskMomMeasure, householdId, momId),
  ])

  // Seed one morning check-in today so user can test the 4-hour Anti-Double-Dosing Shield immediately!
  const morningIso = `${dateStr} 08:18:00`
  await env.DB.prepare(
    `INSERT INTO task_checkins (id, household_id, task_id, profile_id, actor_user_id, actor_name, local_date, checked_at, dose_note)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      crypto.randomUUID(),
      householdId,
      taskCatMedAm,
      catId,
      actorUserId,
      actorName,
      dateStr,
      new Date(Date.now() - 45 * 60_000).toISOString().replace('T', ' ').slice(0, 19),
      '已混罐头全部吃完（示范记录，点该药可测试4小时防重喂拦截）',
    )
    .run()

  // Seed historical checkins for 7-day adherence realism
  const pastCheckinStmts = [-1, -2, -3].map(d =>
    env.DB.prepare(
      `INSERT INTO task_checkins (id, household_id, task_id, profile_id, actor_user_id, actor_name, local_date, checked_at, dose_note)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(
      crypto.randomUUID(),
      householdId,
      taskMomBpAm,
      momId,
      actorUserId,
      actorName,
      dayOffset(d),
      `${dayOffset(d)} 00:05:00`,
      '按时服药',
    ),
  )

  // Seed realistic vitals trends (including abnormal CREA and elevated SBP to demonstrate red flags)
  const vitalSeeds: Array<[string, string, number, string, string, string, string, string]> = [
    [catId, 'weight_cat', 4.52, 'kg', 'ble_device', '小米蓝牙体脂秤(差值)', `${dayOffset(-60)} 09:00:00`, '体况良好'],
    [catId, 'weight_cat', 4.36, 'kg', 'ble_device', '小米蓝牙体脂秤(差值)', `${dayOffset(-30)} 09:00:00`, '略有下降'],
    [catId, 'weight_cat', 4.18, 'kg', 'manual', '', `${dayOffset(-2)} 09:30:00`, '近2月轻度下降需留意食欲'],
    [catId, 'crea_pet', 142, 'μmol/L', 'manual', '瑞鹏张江院生化仪', `${dayOffset(-90)} 11:00:00`, '常规体检'],
    [catId, 'crea_pet', 158, 'μmol/L', 'manual', '瑞鹏张江院生化仪', `${dayOffset(-45)} 11:00:00`, '接近上限'],
    [catId, 'crea_pet', 176, 'μmol/L', 'manual', '瑞鹏张江院生化仪', `${dayOffset(-3)} 11:20:00`, '偏高！医生建议增加饮水并持续护肾片'],
    [catId, 'sdma_pet', 12, 'μg/dL', 'manual', 'IDEXX 化验单', `${dayOffset(-90)} 11:00:00`, '正常'],
    [catId, 'sdma_pet', 15, 'μg/dL', 'manual', 'IDEXX 化验单', `${dayOffset(-3)} 11:20:00`, '轻度升高'],
    [momId, 'bp_sys', 128, 'mmHg', 'ble_device', '欧姆龙蓝牙血压计 HEM-7156T', `${dayOffset(-14)} 08:15:00`, '晨起静坐'],
    [momId, 'bp_sys', 134, 'mmHg', 'apple_health', 'Apple Health / 华为 Watch D', `${dayOffset(-7)} 08:10:00`, '自动同步'],
    [momId, 'bp_sys', 146, 'mmHg', 'ble_device', '欧姆龙蓝牙血压计 HEM-7156T', `${dayOffset(-1)} 20:40:00`, '降温后血压偏高，提醒注意保暖'],
    [momId, 'bp_dia', 78, 'mmHg', 'ble_device', '欧姆龙蓝牙血压计 HEM-7156T', `${dayOffset(-14)} 08:15:00`, '晨起静坐'],
    [momId, 'bp_dia', 82, 'mmHg', 'apple_health', 'Apple Health / 华为 Watch D', `${dayOffset(-7)} 08:10:00`, '自动同步'],
    [momId, 'bp_dia', 91, 'mmHg', 'ble_device', '欧姆龙蓝牙血压计 HEM-7156T', `${dayOffset(-1)} 20:40:00`, '偏高'],
    [momId, 'glucose_fasting', 5.8, 'mmol/L', 'shortcuts_api', '硅基动感 CGM → 快捷指令', `${dayOffset(-10)} 07:30:00`, '空腹正常'],
    [momId, 'glucose_fasting', 6.4, 'mmol/L', 'shortcuts_api', '硅基动感 CGM → 快捷指令', `${dayOffset(-1)} 07:35:00`, '空腹略高'],
    [momId, 'heart_rate', 72, 'bpm', 'apple_health', 'Apple Watch Series 10', `${dayOffset(-1)} 07:40:00`, '静息心率正常'],
  ]

  const vitalStmts = vitalSeeds.map(([pid, key, val, unit, src, dev, recAt, note]) => {
    const kind = pid === catId ? 'pet_cat' : 'senior'
    const status = evaluateStatus(key, val, kind)
    return env.DB.prepare(
      `INSERT INTO vital_logs (id, household_id, profile_id, metric_key, value, unit, status, source, device_name, note, recorded_at, recorded_by_name)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(crypto.randomUUID(), householdId, pid, key, val, unit, status, src, dev, note, recAt, actorName)
  })

  await env.DB.batch([...pastCheckinStmts, ...vitalStmts])
  void morningIso
}

// ============================================================================
// Workspace Serialization
// ============================================================================

async function buildWorkspacePayload(env: Env, user: UserRow, household: HouseholdRow, role: 'admin' | 'caregiver') {
  const { dateStr, timeHm } = getLocalDateParts(new Date(), household.timezone || 'Asia/Shanghai')

  const [membersRes, profilesRes, tasksRes, checkinsRes, vitalsRes, tokensRes] = await Promise.all([
    env.DB.prepare(
      `SELECT hm.household_id, hm.user_id, hm.role, hm.nickname, hm.joined_at, u.email, u.display_name
       FROM household_members hm
       JOIN users u ON u.id = hm.user_id
       WHERE hm.household_id = ?
       ORDER BY hm.role ASC, hm.joined_at ASC`,
    )
      .bind(household.id)
      .all<MemberRow>(),
    env.DB.prepare(
      `SELECT * FROM care_profiles WHERE household_id = ? ORDER BY created_at ASC`,
    )
      .bind(household.id)
      .all<ProfileRow>(),
    env.DB.prepare(
      `SELECT * FROM care_tasks WHERE household_id = ? AND is_active = 1 ORDER BY due_time ASC, created_at ASC`,
    )
      .bind(household.id)
      .all<TaskRow>(),
    env.DB.prepare(
      `SELECT * FROM task_checkins WHERE household_id = ? AND checked_at >= datetime('now', '-14 days') ORDER BY checked_at DESC LIMIT 300`,
    )
      .bind(household.id)
      .all<CheckinRow>(),
    env.DB.prepare(
      `SELECT * FROM vital_logs WHERE household_id = ? ORDER BY recorded_at DESC LIMIT 240`,
    )
      .bind(household.id)
      .all<VitalRow>(),
    env.DB.prepare(
      `SELECT id, household_id, user_id, label, token_prefix, last_used_at, created_at
       FROM device_tokens WHERE household_id = ? ORDER BY created_at DESC`,
    )
      .bind(household.id)
      .all<DeviceTokenRow>(),
  ])

  const checkinsByTask = new Map<string, CheckinRow[]>()
  for (const c of checkinsRes.results || []) {
    const arr = checkinsByTask.get(c.task_id) || []
    arr.push(c)
    checkinsByTask.set(c.task_id, arr)
  }

  const formatCheckin = (c: CheckinRow) => ({
    id: c.id,
    taskId: c.task_id,
    profileId: c.profile_id,
    actorUserId: c.actor_user_id,
    actorName: c.actor_name,
    localDate: c.local_date,
    checkedAt: c.checked_at.includes('T') ? c.checked_at : c.checked_at.replace(' ', 'T') + 'Z',
    doseNote: c.dose_note,
    forcedOverride: c.forced_override === 1,
  })

  const basePublic = (env.APP_PUBLIC_URL || 'https://careloop.roomfit-lab.workers.dev').replace(/\/+$/, '')
  const adminEmail = (env.ADMIN_EMAIL || '').trim().toLowerCase()
  const isPlatformAdmin = Boolean(adminEmail && user.email.toLowerCase() === adminEmail)
  const isDemoSession = user.email.toLowerCase() === 'demo@careloop.app'

  return {
    user: {
      id: user.id,
      email: user.email,
      displayName: user.display_name,
      createdAt: user.created_at,
    },
    isPlatformAdmin,
    isDemoSession,
    household: {
      id: household.id,
      name: household.name,
      inviteCode: household.invite_code,
      calendarToken: household.calendar_token,
      calendarUrl: `${basePublic}/api/calendar/${household.calendar_token}.ics`,
      timezone: household.timezone,
      overdueMinutes: household.overdue_minutes,
      webhookUrl: household.webhook_url,
      webhookPlatform: household.webhook_platform,
      webhookEnabled: household.webhook_enabled === 1,
      role,
      members: (membersRes.results || []).map(m => ({
        userId: m.user_id,
        email: m.email,
        displayName: m.display_name,
        nickname: m.nickname || m.display_name,
        role: m.role === 'admin' ? 'admin' : 'caregiver',
        joinedAt: m.joined_at,
      })),
    },
    profiles: (profilesRes.results || []).map(p => ({
      id: p.id,
      householdId: p.household_id,
      kind: p.kind,
      name: p.name,
      speciesLabel: p.species_label,
      birthYear: p.birth_year,
      gender: p.gender,
      avatarEmoji: p.avatar_emoji,
      weightBaselineKg: p.weight_baseline_kg,
      allergies: p.allergies,
      conditions: p.conditions,
      doctorInfo: p.doctor_info,
      emergencyNote: p.emergency_note,
      shareSlug: p.share_slug,
      shareEnabled: p.share_enabled === 1,
      createdAt: p.created_at,
      updatedAt: p.updated_at,
    })),
    tasks: (tasksRes.results || []).map(t => {
      const list = checkinsByTask.get(t.id) || []
      const todayList = list.filter(c => c.local_date === dateStr).map(formatCheckin)
      const last = list.length > 0 ? formatCheckin(list[0]) : null
      return {
        id: t.id,
        householdId: t.household_id,
        profileId: t.profile_id,
        title: t.title,
        category: t.category,
        dosage: t.dosage,
        scheduleType: t.schedule_type,
        slotLabel: t.slot_label,
        dueTime: t.due_time,
        intervalDays: t.interval_days,
        nextDueDate: t.next_due_date,
        guardHours: t.guard_hours,
        stockRemaining: t.stock_remaining,
        stockUnit: t.stock_unit,
        stockAlertThreshold: t.stock_alert_threshold,
        notes: t.notes,
        isActive: t.is_active === 1,
        todayCheckins: todayList,
        lastCheckin: last,
      }
    }),
    vitals: (vitalsRes.results || []).map(v => ({
      id: v.id,
      householdId: v.household_id,
      profileId: v.profile_id,
      metricKey: v.metric_key,
      value: v.value,
      unit: v.unit,
      status: v.status,
      source: v.source,
      deviceName: v.device_name,
      note: v.note,
      recordedAt: v.recorded_at.includes('T') ? v.recorded_at : v.recorded_at.replace(' ', 'T') + 'Z',
      recordedByName: v.recorded_by_name,
    })),
    deviceTokens: (tokensRes.results || []).map(d => ({
      id: d.id,
      label: d.label,
      tokenPrefix: d.token_prefix,
      lastUsedAt: d.last_used_at,
      createdAt: d.created_at,
    })),
    serverDate: dateStr,
    serverTimeHm: timeHm,
  }
}

// ============================================================================
// ICS Calendar Feed Generator (Native iOS / Android OS Calendar Alarms)
// ============================================================================

function escapeIcs(text: string): string {
  return text.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n')
}

function generateIcsFeed(household: HouseholdRow, profiles: ProfileRow[], tasks: TaskRow[]): string {
  const profileMap = new Map(profiles.map(p => [p.id, p]))
  const { dateStr } = getLocalDateParts(new Date(), household.timezone || 'Asia/Shanghai')
  const ymdCompact = dateStr.replace(/-/g, '')
  const dtStamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z')

  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//CareLoop//Family & Pet Health Schedule//ZH',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeIcs(`CareLoop · ${household.name}`)}`,
    `X-WR-TIMEZONE:${household.timezone || 'Asia/Shanghai'}`,
    'REFRESH-INTERVAL;VALUE=DURATION:PT1H',
    'X-PUBLISHED-TTL:PT1H',
  ]

  for (const task of tasks) {
    const profile = profileMap.get(task.profile_id)
    const who = profile ? `${profile.avatar_emoji} ${profile.name}` : '家庭成员'
    const [hh, mm] = (task.due_time || '08:00').split(':')
    const hhPad = (hh || '08').padStart(2, '0')
    const mmPad = (mm || '00').padStart(2, '0')
    const startDate =
      task.schedule_type === 'periodic' && task.next_due_date
        ? task.next_due_date.replace(/-/g, '')
        : ymdCompact

    const summary = `${who} · ${task.title}${task.dosage ? ` (${task.dosage})` : ''}`
    const desc = [
      `对象：${who}`,
      `任务：${task.title}`,
      task.dosage ? `剂量/方式：${task.dosage}` : '',
      `防重喂保护：${task.guard_hours} 小时`,
      task.notes ? `备注：${task.notes}` : '',
      `打卡链接：https://careloop.roomfit-lab.workers.dev/?task=${task.id}`,
    ]
      .filter(Boolean)
      .join('\n')

    lines.push('BEGIN:VEVENT')
    lines.push(`UID:careloop-task-${task.id}@careloop.health`)
    lines.push(`DTSTAMP:${dtStamp}`)
    lines.push(`DTSTART;TZID=${household.timezone || 'Asia/Shanghai'}:${startDate}T${hhPad}${mmPad}00`)
    lines.push('DURATION:PT15M')
    if (task.schedule_type === 'daily') {
      lines.push('RRULE:FREQ=DAILY')
    } else if (task.interval_days && task.interval_days > 0) {
      lines.push(`RRULE:FREQ=DAILY;INTERVAL=${task.interval_days}`)
    }
    lines.push(`SUMMARY:${escapeIcs(summary)}`)
    lines.push(`DESCRIPTION:${escapeIcs(desc)}`)
    lines.push('BEGIN:VALARM')
    lines.push('ACTION:DISPLAY')
    lines.push(`DESCRIPTION:${escapeIcs(`提醒：${summary}`)}`)
    lines.push('TRIGGER:PT0M')
    lines.push('END:VALARM')
    lines.push('BEGIN:VALARM')
    lines.push('ACTION:DISPLAY')
    lines.push(`DESCRIPTION:${escapeIcs(`即将到期：${summary}`)}`)
    lines.push('TRIGGER:-PT10M')
    lines.push('END:VALARM')
    lines.push('END:VEVENT')
  }

  lines.push('END:VCALENDAR')
  return lines.join('\r\n') + '\r\n'
}

// ============================================================================
// Route Handlers
// ============================================================================

async function handleApi(request: Request, env: Env, ctx: ExecutionContext, cors: Record<string, string>): Promise<Response> {
  const url = new URL(request.url)
  const path = url.pathname
  const method = request.method

  // 1. Health Check
  if (method === 'GET' && path === '/api/health') {
    const countRow = await env.DB.prepare(`SELECT COUNT(*) as cnt FROM households`).first<{ cnt: number }>()
    return jsonResponse(
      {
        ok: true,
        service: 'careloop',
        database: 'careloop-db',
        region: 'apac',
        householdsTotal: countRow?.cnt ?? 0,
        cronEnabled: true,
      },
      200,
      cors,
    )
  }

  // 2. Dynamic Calendar Feed (.ics)
  const icsMatch = /^\/api\/calendar\/([a-zA-Z0-9_-]+)\.ics$/.exec(path)
  if (method === 'GET' && icsMatch) {
    const calToken = icsMatch[1]
    const household = await env.DB.prepare(`SELECT * FROM households WHERE calendar_token = ? LIMIT 1`)
      .bind(calToken)
      .first<HouseholdRow>()
    if (!household) return new Response('Calendar feed not found', { status: 404 })
    const [profilesRes, tasksRes] = await Promise.all([
      env.DB.prepare(`SELECT * FROM care_profiles WHERE household_id = ?`).bind(household.id).all<ProfileRow>(),
      env.DB.prepare(`SELECT * FROM care_tasks WHERE household_id = ? AND is_active = 1`).bind(household.id).all<TaskRow>(),
    ])
    const ics = generateIcsFeed(household, profilesRes.results || [], tasksRes.results || [])
    return new Response(ics, {
      status: 200,
      headers: {
        'Content-Type': 'text/calendar; charset=utf-8',
        'Content-Disposition': `inline; filename="careloop-${household.id.slice(0, 8)}.ics"`,
        'Cache-Control': 'public, max-age=300',
      },
    })
  }

  // 3. Public Read-Only 1-Page Clinical Summary Share
  const shareMatch = /^\/api\/share\/([a-zA-Z0-9_-]+)$/.exec(path)
  if (method === 'GET' && shareMatch) {
    const slug = shareMatch[1]
    const profile = await env.DB.prepare(
      `SELECT * FROM care_profiles WHERE share_slug = ? AND share_enabled = 1 LIMIT 1`,
    )
      .bind(slug)
      .first<ProfileRow>()
    if (!profile) throw new HttpError(404, '该病历摘要分享链接不存在或已关闭。')

    const [hh, tasksRes, checkinsRes, vitalsRes] = await Promise.all([
      env.DB.prepare(`SELECT name, timezone FROM households WHERE id = ?`).bind(profile.household_id).first<{ name: string; timezone: string }>(),
      env.DB.prepare(`SELECT * FROM care_tasks WHERE profile_id = ? AND is_active = 1 ORDER BY due_time ASC`)
        .bind(profile.id)
        .all<TaskRow>(),
      env.DB.prepare(
        `SELECT tc.*, ct.title as task_title
         FROM task_checkins tc
         JOIN care_tasks ct ON ct.id = tc.task_id
         WHERE tc.profile_id = ? AND tc.checked_at >= datetime('now', '-7 days')
         ORDER BY tc.checked_at DESC LIMIT 60`,
      )
        .bind(profile.id)
        .all<CheckinRow & { task_title: string }>(),
      env.DB.prepare(`SELECT * FROM vital_logs WHERE profile_id = ? ORDER BY recorded_at DESC LIMIT 80`)
        .bind(profile.id)
        .all<VitalRow>(),
    ])

    const tasks = tasksRes.results || []
    const checkins = checkinsRes.results || []
    const vitals = vitalsRes.results || []

    const dailyTasks = tasks.filter(t => t.schedule_type === 'daily')
    const expected7d = dailyTasks.length * 7
    const actual7d = checkins.filter(c => dailyTasks.some(t => t.id === c.task_id)).length
    const adherence7dPercent = expected7d > 0 ? Math.min(100, Math.round((actual7d / expected7d) * 100)) : 100

    const latestByMetric = new Map<string, VitalRow>()
    for (const v of vitals) {
      if (!latestByMetric.has(v.metric_key)) latestByMetric.set(v.metric_key, v)
    }

    const formatVital = (v: VitalRow) => ({
      id: v.id,
      householdId: v.household_id,
      profileId: v.profile_id,
      metricKey: v.metric_key,
      value: v.value,
      unit: v.unit,
      status: v.status,
      source: v.source,
      deviceName: v.device_name,
      note: v.note,
      recordedAt: v.recorded_at.includes('T') ? v.recorded_at : v.recorded_at.replace(' ', 'T') + 'Z',
      recordedByName: v.recorded_by_name,
    })

    return jsonResponse(
      {
        profile: {
          id: profile.id,
          householdId: profile.household_id,
          kind: profile.kind,
          name: profile.name,
          speciesLabel: profile.species_label,
          birthYear: profile.birth_year,
          gender: profile.gender,
          avatarEmoji: profile.avatar_emoji,
          weightBaselineKg: profile.weight_baseline_kg,
          allergies: profile.allergies,
          conditions: profile.conditions,
          doctorInfo: profile.doctor_info,
          emergencyNote: profile.emergency_note,
          shareSlug: profile.share_slug,
          shareEnabled: true,
          createdAt: profile.created_at,
          updatedAt: profile.updated_at,
        },
        householdName: hh?.name || '家庭健康空间',
        generatedAt: new Date().toISOString(),
        adherence7dPercent,
        activeTasks: tasks.map(t => {
          const taskLogs = checkins.filter(c => c.task_id === t.id)
          return {
            title: t.title,
            category: t.category,
            dosage: t.dosage,
            dueTime: t.due_time,
            scheduleType: t.schedule_type,
            nextDueDate: t.next_due_date,
            recentCheckins7d: taskLogs.length,
            lastCheckedAt: taskLogs[0]?.checked_at ?? null,
            lastActorName: taskLogs[0]?.actor_name ?? null,
          }
        }),
        latestVitals: Array.from(latestByMetric.values()).map(formatVital),
        abnormalVitals: vitals.filter(v => v.status !== 'normal').slice(0, 12).map(formatVital),
        recentLogs: checkins.slice(0, 15).map(c => ({
          taskTitle: c.task_title,
          actorName: c.actor_name,
          checkedAt: c.checked_at.includes('T') ? c.checked_at : c.checked_at.replace(' ', 'T') + 'Z',
          doseNote: c.dose_note,
        })),
      },
      200,
      cors,
    )
  }

  // 4. Device / iPhone Shortcuts Ingest API (Personal Device Token)
  if (method === 'POST' && path === '/api/ingest/vitals') {
    const auth = request.headers.get('Authorization') || ''
    const rawDevToken = auth.startsWith('Bearer ') ? auth.slice(7).trim() : ''
    if (!rawDevToken.startsWith('cld_')) {
      throw new HttpError(401, '请使用有效的个人设备密钥（Bearer cld_...）。')
    }
    const tokenHash = await sha256Hex(rawDevToken)
    const tokenRow = await env.DB.prepare(
      `SELECT dt.id, dt.household_id, dt.user_id, dt.label, u.display_name
       FROM device_tokens dt
       JOIN users u ON u.id = dt.user_id
       WHERE dt.token_hash = ? LIMIT 1`,
    )
      .bind(tokenHash)
      .first<{ id: string; household_id: string; user_id: string; label: string; display_name: string }>()
    if (!tokenRow) throw new HttpError(401, '设备密钥无效或已吊销。')

    type IngestReading = {
      profileId?: string
      profileName?: string
      metricKey: string
      value: number
      unit?: string
      source?: string
      deviceName?: string
      note?: string
      recordedAt?: string
    }
    const body = await readJsonBody<{ readings?: IngestReading[] } & Partial<IngestReading>>(request)
    const readings: IngestReading[] = Array.isArray(body.readings)
      ? body.readings
      : body.metricKey !== undefined && body.value !== undefined
        ? [body as IngestReading]
        : []
    if (readings.length === 0 || readings.length > 20) {
      throw new HttpError(400, '请提供 1–20 条有效的指标读数（metricKey 与 value）。')
    }

    const profilesRes = await env.DB.prepare(`SELECT * FROM care_profiles WHERE household_id = ?`)
      .bind(tokenRow.household_id)
      .all<ProfileRow>()
    const profiles = profilesRes.results || []
    if (profiles.length === 0) throw new HttpError(404, '该家庭空间尚未创建照护档案。')

    const household = await env.DB.prepare(`SELECT * FROM households WHERE id = ?`)
      .bind(tokenRow.household_id)
      .first<HouseholdRow>()

    const inserted: Array<{ id: string; metricKey: string; value: number; status: string; profileName: string }> = []
    const criticalMsgs: string[] = []

    for (const r of readings) {
      const val = Number(r.value)
      if (!r.metricKey || !Number.isFinite(val)) continue
      const targetProfile =
        (r.profileId && profiles.find(p => p.id === r.profileId)) ||
        (r.profileName && profiles.find(p => p.name.includes(r.profileName!))) ||
        profiles.find(p => p.kind === 'senior' || p.kind === 'family') ||
        profiles[0]

      const unit = r.unit || METRIC_THRESHOLDS[r.metricKey]?.unit || ''
      const status = evaluateStatus(r.metricKey, val, targetProfile.kind)
      const source = ['apple_health', 'health_connect', 'ble_device', 'shortcuts_api'].includes(r.source || '')
        ? r.source!
        : 'shortcuts_api'
      const deviceName = (r.deviceName || tokenRow.label).slice(0, 80)
      const recAt = r.recordedAt
        ? new Date(r.recordedAt).toISOString().replace('T', ' ').slice(0, 19)
        : new Date().toISOString().replace('T', ' ').slice(0, 19)
      const id = crypto.randomUUID()

      await env.DB.prepare(
        `INSERT INTO vital_logs (id, household_id, profile_id, metric_key, value, unit, status, source, device_name, note, recorded_at, recorded_by_name)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
        .bind(
          id,
          tokenRow.household_id,
          targetProfile.id,
          r.metricKey,
          val,
          unit,
          status,
          source,
          deviceName,
          (r.note || '设备自动同步').slice(0, 200),
          recAt,
          tokenRow.display_name,
        )
        .run()

      inserted.push({ id, metricKey: r.metricKey, value: val, status, profileName: targetProfile.name })
      if (status === 'critical') {
        criticalMsgs.push(
          `${targetProfile.avatar_emoji} ${targetProfile.name} ${METRIC_LABELS[r.metricKey] || r.metricKey} 达到 ${val} ${unit}（来源：${deviceName}）`,
        )
      }
    }

    ctx.waitUntil(
      env.DB.prepare(`UPDATE device_tokens SET last_used_at = datetime('now') WHERE id = ?`)
        .bind(tokenRow.id)
        .run(),
    )

    if (criticalMsgs.length > 0 && household && household.webhook_enabled === 1 && household.webhook_url) {
      ctx.waitUntil(
        dispatchWebhook(
          household.webhook_platform,
          household.webhook_url,
          '🚨 设备监测到危急指标异常',
          criticalMsgs.join('\n') + '\n请立即联系家人确认状况！',
        ),
      )
    }

    return jsonResponse({ ok: true, ingested: inserted.length, items: inserted }, 201, cors)
  }

  // 5. Auth: Register (All-member email+password account + create or join household)
  if (method === 'POST' && path === '/api/auth/register') {
    const body = await readJsonBody<{
      email?: string
      password?: string
      displayName?: string
      householdName?: string
      inviteCode?: string
    }>(request)
    const email = (body.email || '').trim().toLowerCase()
    const password = body.password || ''
    const displayName = (body.displayName || '').trim() || email.split('@')[0] || '家庭成员'
    const inviteCodeInput = (body.inviteCode || '').trim().toUpperCase()
    const householdName = (body.householdName || '').trim() || `${displayName}的家庭健康本`

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new HttpError(400, '请输入正确的邮箱地址。')
    }
    if (password.length < 6 || password.length > 100) {
      throw new HttpError(400, '密码长度需在 6–100 位之间。')
    }

    const existing = await env.DB.prepare(`SELECT id FROM users WHERE email = ? LIMIT 1`).bind(email).first()
    if (existing) throw new HttpError(409, '该邮箱已注册，请直接登录。')

    let joinHousehold: HouseholdRow | null = null
    if (inviteCodeInput) {
      joinHousehold = await env.DB.prepare(`SELECT * FROM households WHERE invite_code = ? LIMIT 1`)
        .bind(inviteCodeInput)
        .first<HouseholdRow>()
      if (!joinHousehold) throw new HttpError(404, '家庭邀请码无效，请向家庭管理员核对。')
    }

    const userId = crypto.randomUUID()
    const passHash = await hashPassword(password)
    await env.DB.prepare(
      `INSERT INTO users (id, email, display_name, password_hash, last_login_at) VALUES (?, ?, ?, ?, datetime('now'))`,
    )
      .bind(userId, email, displayName.slice(0, 40), passHash)
      .run()

    let household: HouseholdRow
    let role: 'admin' | 'caregiver' = 'admin'

    if (joinHousehold) {
      household = joinHousehold
      role = 'caregiver'
      await env.DB.prepare(
        `INSERT INTO household_members (household_id, user_id, role, nickname) VALUES (?, ?, 'caregiver', ?)`,
      )
        .bind(household.id, userId, displayName.slice(0, 40))
        .run()
    } else {
      const hhId = crypto.randomUUID()
      const inviteCode = randomCode(6)
      const calToken = randomHex(18)
      await env.DB.batch([
        env.DB.prepare(
          `INSERT INTO households (id, name, invite_code, calendar_token, created_by) VALUES (?, ?, ?, ?, ?)`,
        ).bind(hhId, householdName.slice(0, 48), inviteCode, calToken, userId),
        env.DB.prepare(
          `INSERT INTO household_members (household_id, user_id, role, nickname) VALUES (?, ?, 'admin', ?)`,
        ).bind(hhId, userId, displayName.slice(0, 40)),
      ])
      await seedStarterFamilyData(env, hhId, userId, displayName.slice(0, 40))
      const createdHh = await env.DB.prepare(`SELECT * FROM households WHERE id = ?`).bind(hhId).first<HouseholdRow>()
      household = createdHh!
    }

    const token = await createSession(env, userId, request.headers.get('User-Agent') || '')
    const userRow = (await env.DB.prepare(`SELECT * FROM users WHERE id = ?`).bind(userId).first<UserRow>())!
    const workspace = await buildWorkspacePayload(env, userRow, household, role)

    console.log(JSON.stringify({ event: 'user_registered', userId, householdId: household.id, joinedByInvite: Boolean(joinHousehold) }))
    return jsonResponse({ ...workspace, token }, 201, cors, {
      'Set-Cookie': buildSessionCookie(token, request),
    })
  }

  // 6. Auth: Login
  if (method === 'POST' && path === '/api/auth/login') {
    const body = await readJsonBody<{ email?: string; password?: string }>(request)
    const email = (body.email || '').trim().toLowerCase()
    const password = body.password || ''
    if (!email || !password) throw new HttpError(400, '请输入邮箱和密码。')

    const user = await env.DB.prepare(`SELECT * FROM users WHERE email = ? LIMIT 1`).bind(email).first<UserRow>()
    if (!user || !(await verifyPassword(password, user.password_hash))) {
      throw new HttpError(401, '邮箱或密码错误。')
    }

    const hh = await getActiveHouseholdForUser(env, user.id)
    if (!hh) throw new HttpError(404, '未找到关联家庭空间。')

    const token = await createSession(env, user.id, request.headers.get('User-Agent') || '')
    ctx.waitUntil(env.DB.prepare(`UPDATE users SET last_login_at = datetime('now') WHERE id = ?`).bind(user.id).run())
    const workspace = await buildWorkspacePayload(env, user, hh.household, hh.role)

    return jsonResponse({ ...workspace, token }, 200, cors, {
      'Set-Cookie': buildSessionCookie(token, request),
    })
  }

  // 7. Auth: Logout
  if (method === 'POST' && path === '/api/auth/logout') {
    const authHeader = request.headers.get('Authorization') || ''
    const rawToken = authHeader.startsWith('Bearer ')
      ? authHeader.slice(7).trim()
      : parseCookies(request.headers.get('Cookie'))[SESSION_COOKIE] || ''
    if (rawToken) {
      const tokenHash = await sha256Hex(rawToken)
      await env.DB.prepare(`DELETE FROM sessions WHERE token_hash = ?`).bind(tokenHash).run()
    }
    return jsonResponse({ ok: true }, 200, cors, {
      'Set-Cookie': buildSessionCookie('', request, 0),
    })
  }

  // 7b. Auth: One-Click Isolated Demo Sandbox Preview (Never grants Platform Admin)
  if (method === 'POST' && path === '/api/auth/demo') {
    const demoEmail = 'demo@careloop.app'
    let demoUser = await env.DB.prepare(`SELECT * FROM users WHERE email = ? LIMIT 1`)
      .bind(demoEmail)
      .first<UserRow>()

    if (!demoUser) {
      const userId = crypto.randomUUID()
      const passHash = await hashPassword(randomHex(24))
      await env.DB.prepare(
        `INSERT INTO users (id, email, display_name, password_hash, last_login_at) VALUES (?, ?, ?, ?, datetime('now'))`,
      )
        .bind(userId, demoEmail, '示范家庭管理员', passHash)
        .run()

      const hhId = crypto.randomUUID()
      const inviteCode = randomCode(6)
      const calToken = randomHex(18)
      await env.DB.batch([
        env.DB.prepare(
          `INSERT INTO households (id, name, invite_code, calendar_token, created_by) VALUES (?, ?, ?, ?, ?)`,
        ).bind(hhId, '糯米与妈妈的示范健康本', inviteCode, calToken, userId),
        env.DB.prepare(
          `INSERT INTO household_members (household_id, user_id, role, nickname) VALUES (?, ?, 'admin', ?)`,
        ).bind(hhId, userId, '示范家庭管理员'),
      ])
      await seedStarterFamilyData(env, hhId, userId, '示范家庭管理员')
      demoUser = (await env.DB.prepare(`SELECT * FROM users WHERE id = ?`).bind(userId).first<UserRow>())!
    }

    const hh = await getActiveHouseholdForUser(env, demoUser.id)
    if (!hh) throw new HttpError(500, '示范空间初始化失败。')
    const token = await createSession(env, demoUser.id, request.headers.get('User-Agent') || 'demo')
    const workspace = await buildWorkspacePayload(env, demoUser, hh.household, hh.role)
    return jsonResponse({ ...workspace, token }, 200, cors, {
      'Set-Cookie': buildSessionCookie(token, request),
    })
  }

  // 8. Workspace Bootstrap (Unauthenticated returns user: null cleanly)
  if (method === 'GET' && path === '/api/workspace') {
    const user = await authenticateUser(request, env)
    if (!user) {
      const { dateStr, timeHm } = getLocalDateParts(new Date(), 'Asia/Shanghai')
      return jsonResponse(
        {
          user: null,
          household: null,
          profiles: [],
          tasks: [],
          vitals: [],
          deviceTokens: [],
          serverDate: dateStr,
          serverTimeHm: timeHm,
        },
        200,
        cors,
      )
    }
    const hh = await getActiveHouseholdForUser(env, user.id)
    if (!hh) throw new HttpError(404, '未找到家庭空间。')
    const workspace = await buildWorkspacePayload(env, user, hh.household, hh.role)
    return jsonResponse(workspace, 200, cors)
  }

  // === Protected Routes Below ===
  const { user, household, role } = await requireAuthHousehold(request, env)

  // 8b. Platform Owner Admin Console (Strictly restricted to env.ADMIN_EMAIL)
  if (method === 'GET' && path === '/api/admin/overview') {
    const adminEmail = (env.ADMIN_EMAIL || '').trim().toLowerCase()
    if (!adminEmail || user.email.toLowerCase() !== adminEmail) {
      throw new HttpError(403, '仅平台总管理员账号可查看全库总控后台。')
    }

    const [
      cUsers,
      cHouseholds,
      cProfiles,
      cTasks,
      cCheckins,
      cVitals,
      cAlerts,
      usersRes,
      householdsRes,
      vitalsRes,
      alertsRes,
    ] = await Promise.all([
      env.DB.prepare(`SELECT COUNT(*) as c FROM users`).first<{ c: number }>(),
      env.DB.prepare(`SELECT COUNT(*) as c FROM households`).first<{ c: number }>(),
      env.DB.prepare(`SELECT COUNT(*) as c FROM care_profiles`).first<{ c: number }>(),
      env.DB.prepare(`SELECT COUNT(*) as c FROM care_tasks WHERE is_active = 1`).first<{ c: number }>(),
      env.DB.prepare(`SELECT COUNT(*) as c FROM task_checkins`).first<{ c: number }>(),
      env.DB.prepare(`SELECT COUNT(*) as c FROM vital_logs`).first<{ c: number }>(),
      env.DB.prepare(`SELECT COUNT(*) as c FROM alert_dispatches`).first<{ c: number }>(),
      env.DB.prepare(`SELECT id, email, display_name, created_at, last_login_at FROM users ORDER BY created_at DESC LIMIT 50`).all<{
        id: string
        email: string
        display_name: string
        created_at: string
        last_login_at: string | null
      }>(),
      env.DB.prepare(
        `SELECT h.id, h.name, h.invite_code, h.overdue_minutes, h.webhook_enabled, h.webhook_platform, h.created_at,
                (SELECT COUNT(*) FROM household_members hm WHERE hm.household_id = h.id) as member_count,
                (SELECT COUNT(*) FROM care_profiles cp WHERE cp.household_id = h.id) as profile_count
         FROM households h
         ORDER BY h.created_at DESC LIMIT 50`,
      ).all<{
        id: string
        name: string
        invite_code: string
        overdue_minutes: number
        webhook_enabled: number
        webhook_platform: string
        created_at: string
        member_count: number
        profile_count: number
      }>(),
      env.DB.prepare(
        `SELECT v.id, h.name as household_name, cp.name as profile_name, v.metric_key, v.value, v.unit, v.status, v.source, v.device_name, v.recorded_at
         FROM vital_logs v
         JOIN households h ON h.id = v.household_id
         JOIN care_profiles cp ON cp.id = v.profile_id
         ORDER BY v.recorded_at DESC LIMIT 40`,
      ).all<{
        id: string
        household_name: string
        profile_name: string
        metric_key: string
        value: number
        unit: string
        status: string
        source: string
        device_name: string
        recorded_at: string
      }>(),
      env.DB.prepare(
        `SELECT a.id, h.name as household_name, a.kind, a.payload_summary, a.status, a.created_at
         FROM alert_dispatches a
         JOIN households h ON h.id = a.household_id
         ORDER BY a.created_at DESC LIMIT 40`,
      ).all<{
        id: string
        household_name: string
        kind: string
        payload_summary: string
        status: string
        created_at: string
      }>(),
    ])

    return jsonResponse(
      {
        counts: {
          users: cUsers?.c ?? 0,
          households: cHouseholds?.c ?? 0,
          profiles: cProfiles?.c ?? 0,
          tasks: cTasks?.c ?? 0,
          checkins: cCheckins?.c ?? 0,
          vitals: cVitals?.c ?? 0,
          alerts: cAlerts?.c ?? 0,
        },
        users: (usersRes.results || []).map(u => ({
          id: u.id,
          email: u.email,
          displayName: u.display_name,
          createdAt: u.created_at,
          lastLoginAt: u.last_login_at,
        })),
        households: (householdsRes.results || []).map(h => ({
          id: h.id,
          name: h.name,
          inviteCode: h.invite_code,
          memberCount: h.member_count,
          profileCount: h.profile_count,
          overdueMinutes: h.overdue_minutes,
          webhookEnabled: h.webhook_enabled === 1,
          webhookPlatform: h.webhook_platform,
          createdAt: h.created_at,
        })),
        recentVitals: (vitalsRes.results || []).map(v => ({
          id: v.id,
          householdName: v.household_name,
          profileName: v.profile_name,
          metricKey: v.metric_key,
          value: v.value,
          unit: v.unit,
          status: v.status,
          source: v.source,
          deviceName: v.device_name,
          recordedAt: v.recorded_at,
        })),
        recentAlerts: (alertsRes.results || []).map(a => ({
          id: a.id,
          householdName: a.household_name,
          kind: a.kind,
          payloadSummary: a.payload_summary,
          status: a.status,
          createdAt: a.created_at,
        })),
      },
      200,
      cors,
    )
  }

  // 9. Household: Join via Invite Code
  if (method === 'POST' && path === '/api/household/join') {
    const body = await readJsonBody<{ inviteCode?: string }>(request)
    const code = (body.inviteCode || '').trim().toUpperCase()
    if (!code) throw new HttpError(400, '请输入 6 位家庭邀请码。')
    const target = await env.DB.prepare(`SELECT * FROM households WHERE invite_code = ? LIMIT 1`)
      .bind(code)
      .first<HouseholdRow>()
    if (!target) throw new HttpError(404, '未找到该邀请码对应的家庭空间。')

    await env.DB.prepare(
      `INSERT INTO household_members (household_id, user_id, role, nickname, joined_at)
       VALUES (?, ?, 'caregiver', ?, datetime('now'))
       ON CONFLICT(household_id, user_id) DO UPDATE SET joined_at = datetime('now')`,
    )
      .bind(target.id, user.id, user.display_name)
      .run()

    const updated = await getActiveHouseholdForUser(env, user.id)
    const workspace = await buildWorkspacePayload(env, user, updated!.household, updated!.role)
    return jsonResponse(workspace, 200, cors)
  }

  // 10. Household: Rotate Invite Code (Admin)
  if (method === 'POST' && path === '/api/household/invite/rotate') {
    if (role !== 'admin') throw new HttpError(403, '仅家庭管理员可以重置邀请码。')
    const nextCode = randomCode(6)
    await env.DB.prepare(`UPDATE households SET invite_code = ?, updated_at = datetime('now') WHERE id = ?`)
      .bind(nextCode, household.id)
      .run()
    return jsonResponse({ inviteCode: nextCode }, 200, cors)
  }

  // 11. Household: Update Settings (Name, Overdue Threshold, Webhook)
  if (method === 'PATCH' && path === '/api/household/settings') {
    const body = await readJsonBody<{
      name?: string
      overdueMinutes?: number
      webhookUrl?: string
      webhookPlatform?: string
      webhookEnabled?: boolean
    }>(request)
    const nextName = (body.name ?? household.name).trim().slice(0, 48) || household.name
    const nextOverdue = Math.max(10, Math.min(240, Math.round(Number(body.overdueMinutes ?? household.overdue_minutes))))
    const nextPlatform = ['generic', 'feishu', 'dingtalk', 'wecom', 'bark'].includes(body.webhookPlatform || '')
      ? body.webhookPlatform!
      : household.webhook_platform
    const nextWebhookUrl = body.webhookUrl !== undefined ? sanitizeWebhookUrl(body.webhookUrl) : household.webhook_url
    const nextWebhookEnabled = body.webhookEnabled !== undefined ? (body.webhookEnabled ? 1 : 0) : household.webhook_enabled

    await env.DB.prepare(
      `UPDATE households
       SET name = ?, overdue_minutes = ?, webhook_url = ?, webhook_platform = ?, webhook_enabled = ?, updated_at = datetime('now')
       WHERE id = ?`,
    )
      .bind(nextName, nextOverdue, nextWebhookUrl, nextPlatform, nextWebhookEnabled, household.id)
      .run()

    const refreshed = (await env.DB.prepare(`SELECT * FROM households WHERE id = ?`).bind(household.id).first<HouseholdRow>())!
    const workspace = await buildWorkspacePayload(env, user, refreshed, role)
    return jsonResponse(workspace, 200, cors)
  }

  // 12. Household: Test Webhook Push
  if (method === 'POST' && path === '/api/household/webhook/test') {
    if (!household.webhook_url) throw new HttpError(400, '请先保存 Webhook 推送地址。')
    const result = await dispatchWebhook(
      household.webhook_platform,
      household.webhook_url,
      '测试家庭超时兜底告警',
      `来自「${household.name}」的测试通知：当成员超过 ${household.overdue_minutes} 分钟未喂药或监测到危急指标时，家人将自动收到此类告警。`,
    )
    return jsonResponse({ ok: result.ok, httpStatus: result.status }, result.ok ? 200 : 502, cors)
  }

  // 13. Profiles: Create / Update / Delete / Share
  if (method === 'POST' && path === '/api/profiles') {
    const b = await readJsonBody<{
      kind?: string
      name?: string
      speciesLabel?: string
      birthYear?: number | null
      gender?: string
      avatarEmoji?: string
      weightBaselineKg?: number | null
      allergies?: string
      conditions?: string
      doctorInfo?: string
      emergencyNote?: string
    }>(request)
    const name = (b.name || '').trim().slice(0, 32)
    if (!name) throw new HttpError(400, '请填写照护对象名称。')
    const kind = ['pet_cat', 'pet_dog', 'senior', 'family'].includes(b.kind || '') ? b.kind! : 'pet_cat'
    const defaultEmoji = kind === 'pet_cat' ? '🐱' : kind === 'pet_dog' ? '🐶' : kind === 'senior' ? '👵' : '🧑'
    const id = crypto.randomUUID()
    await env.DB.prepare(
      `INSERT INTO care_profiles (id, household_id, kind, name, species_label, birth_year, gender, avatar_emoji, weight_baseline_kg, allergies, conditions, doctor_info, emergency_note)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
      .bind(
        id,
        household.id,
        kind,
        name,
        (b.speciesLabel || '').trim().slice(0, 60),
        b.birthYear ? Number(b.birthYear) : null,
        (b.gender || '').trim().slice(0, 12),
        (b.avatarEmoji || defaultEmoji).trim().slice(0, 8),
        b.weightBaselineKg ? Number(b.weightBaselineKg) : null,
        (b.allergies || '').trim().slice(0, 240),
        (b.conditions || '').trim().slice(0, 240),
        (b.doctorInfo || '').trim().slice(0, 240),
        (b.emergencyNote || '').trim().slice(0, 240),
      )
      .run()

    const workspace = await buildWorkspacePayload(env, user, household, role)
    return jsonResponse({ id, workspace }, 201, cors)
  }

  const profileShareMatch = /^\/api\/profiles\/([a-zA-Z0-9-]+)\/share$/.exec(path)
  if (method === 'POST' && profileShareMatch) {
    const profileId = profileShareMatch[1]
    const b = await readJsonBody<{ enabled?: boolean }>(request)
    const profile = await env.DB.prepare(`SELECT * FROM care_profiles WHERE id = ? AND household_id = ?`)
      .bind(profileId, household.id)
      .first<ProfileRow>()
    if (!profile) throw new HttpError(404, '未找到该照护对象。')

    const enabled = b.enabled !== false ? 1 : 0
    const slug = profile.share_slug || randomCode(10, 'abcdefghjkmnpqrstuvwxyz23456789')
    await env.DB.prepare(
      `UPDATE care_profiles SET share_slug = ?, share_enabled = ?, updated_at = datetime('now') WHERE id = ?`,
    )
      .bind(slug, enabled, profileId)
      .run()
    const basePublic = (env.APP_PUBLIC_URL || 'https://careloop.roomfit-lab.workers.dev').replace(/\/+$/, '')
    return jsonResponse({ shareSlug: slug, shareEnabled: enabled === 1, shareUrl: `${basePublic}/?share=${slug}` }, 200, cors)
  }

  const profileIdMatch = /^\/api\/profiles\/([a-zA-Z0-9-]+)$/.exec(path)
  if (profileIdMatch) {
    const profileId = profileIdMatch[1]
    const existing = await env.DB.prepare(`SELECT * FROM care_profiles WHERE id = ? AND household_id = ?`)
      .bind(profileId, household.id)
      .first<ProfileRow>()
    if (!existing) throw new HttpError(404, '未找到该照护对象。')

    if (method === 'PATCH') {
      const b = await readJsonBody<Record<string, unknown>>(request)
      await env.DB.prepare(
        `UPDATE care_profiles SET
           name = ?, species_label = ?, allergies = ?, conditions = ?, doctor_info = ?, emergency_note = ?,
           weight_baseline_kg = ?, updated_at = datetime('now')
         WHERE id = ? AND household_id = ?`,
      )
        .bind(
          String(b.name ?? existing.name).trim().slice(0, 32) || existing.name,
          String(b.speciesLabel ?? existing.species_label).trim().slice(0, 60),
          String(b.allergies ?? existing.allergies).trim().slice(0, 240),
          String(b.conditions ?? existing.conditions).trim().slice(0, 240),
          String(b.doctorInfo ?? existing.doctor_info).trim().slice(0, 240),
          String(b.emergencyNote ?? existing.emergency_note).trim().slice(0, 240),
          b.weightBaselineKg !== undefined && b.weightBaselineKg !== null ? Number(b.weightBaselineKg) : existing.weight_baseline_kg,
          profileId,
          household.id,
        )
        .run()
      const workspace = await buildWorkspacePayload(env, user, household, role)
      return jsonResponse(workspace, 200, cors)
    }

    if (method === 'DELETE') {
      await env.DB.prepare(`DELETE FROM care_profiles WHERE id = ? AND household_id = ?`).bind(profileId, household.id).run()
      const workspace = await buildWorkspacePayload(env, user, household, role)
      return jsonResponse(workspace, 200, cors)
    }
  }

  // 14. Tasks: Create / Delete / Check-in (with 4-Hour Anti-Double-Dosing Shield!)
  if (method === 'POST' && path === '/api/tasks') {
    const b = await readJsonBody<{
      profileId?: string
      title?: string
      category?: string
      dosage?: string
      scheduleType?: string
      slotLabel?: string
      dueTime?: string
      intervalDays?: number | null
      nextDueDate?: string | null
      guardHours?: number
      stockRemaining?: number | null
      stockUnit?: string
      stockAlertThreshold?: number
      notes?: string
    }>(request)
    if (!b.profileId || !b.title?.trim()) throw new HttpError(400, '请选择对象并填写用药/护理任务名称。')
    const profile = await env.DB.prepare(`SELECT id FROM care_profiles WHERE id = ? AND household_id = ?`)
      .bind(b.profileId, household.id)
      .first()
    if (!profile) throw new HttpError(404, '照护对象不存在。')

    const scheduleType = b.scheduleType === 'periodic' ? 'periodic' : 'daily'
    const slotLabel =
      scheduleType === 'periodic'
        ? 'periodic'
        : ['morning', 'noon', 'evening', 'bedtime'].includes(b.slotLabel || '')
          ? b.slotLabel!
          : 'morning'
    const id = crypto.randomUUID()
    await env.DB.prepare(
      `INSERT INTO care_tasks (id, household_id, profile_id, title, category, dosage, schedule_type, slot_label, due_time, interval_days, next_due_date, guard_hours, stock_remaining, stock_unit, stock_alert_threshold, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
      .bind(
        id,
        household.id,
        b.profileId,
        b.title.trim().slice(0, 60),
        ['medication', 'deworm', 'vaccine', 'measurement', 'recheck', 'care'].includes(b.category || '')
          ? b.category!
          : 'medication',
        (b.dosage || '').trim().slice(0, 60),
        scheduleType,
        slotLabel,
        /^\d{2}:\d{2}$/.test(b.dueTime || '') ? b.dueTime! : '08:00',
        scheduleType === 'periodic' ? Math.max(1, Number(b.intervalDays || 30)) : null,
        scheduleType === 'periodic' ? b.nextDueDate || getLocalDateParts(new Date(), household.timezone).dateStr : null,
        Math.max(1, Math.min(72, Number(b.guardHours ?? 4))),
        b.stockRemaining !== undefined && b.stockRemaining !== null && b.stockRemaining !== ('' as unknown as number)
          ? Math.max(0, Number(b.stockRemaining))
          : null,
        (b.stockUnit || '粒').trim().slice(0, 12),
        Math.max(0, Number(b.stockAlertThreshold ?? 7)),
        (b.notes || '').trim().slice(0, 200),
      )
      .run()

    const workspace = await buildWorkspacePayload(env, user, household, role)
    return jsonResponse({ id, workspace }, 201, cors)
  }

  const taskCheckinMatch = /^\/api\/tasks\/([a-zA-Z0-9-]+)\/checkin$/.exec(path)
  if (method === 'POST' && taskCheckinMatch) {
    const taskId = taskCheckinMatch[1]
    const b = await readJsonBody<{ doseNote?: string; force?: boolean }>(request)
    const task = await env.DB.prepare(`SELECT * FROM care_tasks WHERE id = ? AND household_id = ? AND is_active = 1`)
      .bind(taskId, household.id)
      .first<TaskRow>()
    if (!task) throw new HttpError(404, '该照护任务不存在。')

    const { dateStr } = getLocalDateParts(new Date(), household.timezone || 'Asia/Shanghai')

    // SERVER-SIDE ANTI-DOUBLE-DOSING GUARD
    const recent = await env.DB.prepare(
      `SELECT * FROM task_checkins WHERE task_id = ? ORDER BY checked_at DESC LIMIT 1`,
    )
      .bind(taskId)
      .first<CheckinRow>()

    if (recent && !b.force) {
      const lastMs = Date.parse(recent.checked_at.includes('T') ? recent.checked_at : recent.checked_at.replace(' ', 'T') + 'Z')
      const minutesAgo = Math.max(0, Math.round((Date.now() - lastMs) / 60_000))
      if (minutesAgo < task.guard_hours * 60) {
        throw new HttpError(409, `${recent.actor_name} 已在 ${minutesAgo} 分钟前打卡「${task.title}」，防重喂锁已拦截！`, {
          code: 'DOUBLE_DOSE_GUARD',
          guardHours: task.guard_hours,
          minutesAgo,
          lastCheckin: {
            id: recent.id,
            taskId: recent.task_id,
            profileId: recent.profile_id,
            actorUserId: recent.actor_user_id,
            actorName: recent.actor_name,
            localDate: recent.local_date,
            checkedAt: recent.checked_at.includes('T') ? recent.checked_at : recent.checked_at.replace(' ', 'T') + 'Z',
            doseNote: recent.dose_note,
            forcedOverride: recent.forced_override === 1,
          },
        })
      }
    }

    const checkinId = crypto.randomUUID()
    const stmts: D1PreparedStatement[] = [
      env.DB.prepare(
        `INSERT INTO task_checkins (id, household_id, task_id, profile_id, actor_user_id, actor_name, local_date, dose_note, forced_override)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).bind(
        checkinId,
        household.id,
        task.id,
        task.profile_id,
        user.id,
        user.display_name,
        dateStr,
        (b.doseNote || '').trim().slice(0, 140),
        b.force ? 1 : 0,
      ),
    ]

    let nextStock = task.stock_remaining
    if (task.stock_remaining !== null && task.stock_remaining > 0) {
      nextStock = task.stock_remaining - 1
      stmts.push(
        env.DB.prepare(`UPDATE care_tasks SET stock_remaining = ?, updated_at = datetime('now') WHERE id = ?`)
          .bind(nextStock, task.id),
      )
    }

    if (task.schedule_type === 'periodic' && task.interval_days) {
      const nextDue = addDaysYmd(dateStr, task.interval_days)
      stmts.push(
        env.DB.prepare(`UPDATE care_tasks SET next_due_date = ?, updated_at = datetime('now') WHERE id = ?`)
          .bind(nextDue, task.id),
      )
    }

    await env.DB.batch(stmts)

    // Non-blocking low-stock webhook alert
    if (
      nextStock !== null &&
      task.stock_alert_threshold > 0 &&
      nextStock <= task.stock_alert_threshold &&
      household.webhook_enabled === 1 &&
      household.webhook_url
    ) {
      ctx.waitUntil(
        dispatchWebhook(
          household.webhook_platform,
          household.webhook_url,
          '💊 药品余量不足提醒',
          `「${task.title}」刚由 ${user.display_name} 打卡，当前仅剩 ${nextStock} ${task.stock_unit}，请及时补货。`,
        ),
      )
    }

    const workspace = await buildWorkspacePayload(env, user, household, role)
    return jsonResponse({ checkinId, workspace }, 201, cors)
  }

  const taskIdMatch = /^\/api\/tasks\/([a-zA-Z0-9-]+)$/.exec(path)
  if (method === 'DELETE' && taskIdMatch) {
    await env.DB.prepare(`UPDATE care_tasks SET is_active = 0, updated_at = datetime('now') WHERE id = ? AND household_id = ?`)
      .bind(taskIdMatch[1], household.id)
      .run()
    const workspace = await buildWorkspacePayload(env, user, household, role)
    return jsonResponse(workspace, 200, cors)
  }

  const checkinIdMatch = /^\/api\/checkins\/([a-zA-Z0-9-]+)$/.exec(path)
  if (method === 'DELETE' && checkinIdMatch) {
    await env.DB.prepare(`DELETE FROM task_checkins WHERE id = ? AND household_id = ?`)
      .bind(checkinIdMatch[1], household.id)
      .run()
    const workspace = await buildWorkspacePayload(env, user, household, role)
    return jsonResponse(workspace, 200, cors)
  }

  // 15. Vitals: Record / Delete (Manual + BLE Direct + HealthKit / Health Connect)
  if (method === 'POST' && path === '/api/vitals') {
    const b = await readJsonBody<{
      profileId?: string
      metricKey?: string
      value?: number
      unit?: string
      source?: string
      deviceName?: string
      note?: string
      recordedAt?: string
    }>(request)
    const val = Number(b.value)
    if (!b.profileId || !b.metricKey || !Number.isFinite(val)) {
      throw new HttpError(400, '请完整填写指标类型和数值。')
    }
    const profile = await env.DB.prepare(`SELECT * FROM care_profiles WHERE id = ? AND household_id = ?`)
      .bind(b.profileId, household.id)
      .first<ProfileRow>()
    if (!profile) throw new HttpError(404, '照护对象不存在。')

    const unit = (b.unit || METRIC_THRESHOLDS[b.metricKey]?.unit || '').slice(0, 20)
    const status = evaluateStatus(b.metricKey, val, profile.kind)
    const source = ['manual', 'apple_health', 'health_connect', 'ble_device', 'shortcuts_api'].includes(b.source || '')
      ? b.source!
      : 'manual'
    const recAt = b.recordedAt
      ? new Date(b.recordedAt).toISOString().replace('T', ' ').slice(0, 19)
      : new Date().toISOString().replace('T', ' ').slice(0, 19)

    const id = crypto.randomUUID()
    await env.DB.prepare(
      `INSERT INTO vital_logs (id, household_id, profile_id, metric_key, value, unit, status, source, device_name, note, recorded_at, recorded_by_name)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
      .bind(
        id,
        household.id,
        profile.id,
        b.metricKey,
        val,
        unit,
        status,
        source,
        (b.deviceName || '').trim().slice(0, 80),
        (b.note || '').trim().slice(0, 200),
        recAt,
        user.display_name,
      )
      .run()

    if (status === 'critical' && household.webhook_enabled === 1 && household.webhook_url) {
      ctx.waitUntil(
        dispatchWebhook(
          household.webhook_platform,
          household.webhook_url,
          '🚨 危急指标异常警报',
          `${profile.avatar_emoji} ${profile.name} 的「${METRIC_LABELS[b.metricKey] || b.metricKey}」达到 ${val} ${unit}（已触发危急标红，记录人：${user.display_name}），请立刻关注！`,
        ),
      )
    }

    const workspace = await buildWorkspacePayload(env, user, household, role)
    return jsonResponse({ id, status, workspace }, 201, cors)
  }

  const vitalIdMatch = /^\/api\/vitals\/([a-zA-Z0-9-]+)$/.exec(path)
  if (method === 'DELETE' && vitalIdMatch) {
    await env.DB.prepare(`DELETE FROM vital_logs WHERE id = ? AND household_id = ?`)
      .bind(vitalIdMatch[1], household.id)
      .run()
    const workspace = await buildWorkspacePayload(env, user, household, role)
    return jsonResponse(workspace, 200, cors)
  }

  // 16. Device Tokens (for Apple Health Shortcuts / Wearable Sync)
  if (method === 'POST' && path === '/api/device-tokens') {
    const b = await readJsonBody<{ label?: string }>(request)
    const rawToken = `cld_${randomHex(24)}`
    const tokenHash = await sha256Hex(rawToken)
    const id = crypto.randomUUID()
    await env.DB.prepare(
      `INSERT INTO device_tokens (id, household_id, user_id, label, token_hash, token_prefix) VALUES (?, ?, ?, ?, ?, ?)`,
    )
      .bind(id, household.id, user.id, (b.label || 'iPhone 快捷指令 / 手环同步').trim().slice(0, 60), tokenHash, rawToken.slice(0, 12))
      .run()
    const workspace = await buildWorkspacePayload(env, user, household, role)
    return jsonResponse({ id, rawToken, workspace }, 201, cors)
  }

  const tokenIdMatch = /^\/api\/device-tokens\/([a-zA-Z0-9-]+)$/.exec(path)
  if (method === 'DELETE' && tokenIdMatch) {
    await env.DB.prepare(`DELETE FROM device_tokens WHERE id = ? AND household_id = ?`)
      .bind(tokenIdMatch[1], household.id)
      .run()
    const workspace = await buildWorkspacePayload(env, user, household, role)
    return jsonResponse(workspace, 200, cors)
  }

  throw new HttpError(404, '接口路径不存在。')
}

// ============================================================================
// Scheduled Cron Overdue Escalation Engine (Runs every 15 mins on Cloudflare)
// ============================================================================

async function runOverdueCron(env: Env): Promise<void> {
  const householdsRes = await env.DB.prepare(
    `SELECT * FROM households WHERE webhook_enabled = 1 AND webhook_url != ''`,
  ).all<HouseholdRow>()

  const households = householdsRes.results || []
  const now = new Date()

  for (const hh of households) {
    const { dateStr, minutesOfDay } = getLocalDateParts(now, hh.timezone || 'Asia/Shanghai')
    const [tasksRes, profilesRes, todayCheckinsRes] = await Promise.all([
      env.DB.prepare(
        `SELECT * FROM care_tasks WHERE household_id = ? AND is_active = 1 AND schedule_type = 'daily'`,
      )
        .bind(hh.id)
        .all<TaskRow>(),
      env.DB.prepare(`SELECT id, name, avatar_emoji FROM care_profiles WHERE household_id = ?`)
        .bind(hh.id)
        .all<{ id: string; name: string; avatar_emoji: string }>(),
      env.DB.prepare(`SELECT DISTINCT task_id FROM task_checkins WHERE household_id = ? AND local_date = ?`)
        .bind(hh.id, dateStr)
        .all<{ task_id: string }>(),
    ])

    const doneTaskIds = new Set((todayCheckinsRes.results || []).map(r => r.task_id))
    const profileMap = new Map((profilesRes.results || []).map(p => [p.id, p]))

    for (const task of tasksRes.results || []) {
      if (doneTaskIds.has(task.id)) continue
      const dueMins = parseMinutesHm(task.due_time)
      const overdueBy = minutesOfDay - dueMins
      if (overdueBy < hh.overdue_minutes || overdueBy > 360) continue

      const dedupeKey = `overdue:${task.id}:${dateStr}`
      const exists = await env.DB.prepare(`SELECT id FROM alert_dispatches WHERE dedupe_key = ? LIMIT 1`)
        .bind(dedupeKey)
        .first()
      if (exists) continue

      const profile = profileMap.get(task.profile_id)
      const who = profile ? `${profile.avatar_emoji} ${profile.name}` : '家庭成员'
      const summary = `${who}「${task.title}」原定 ${task.due_time}，已超时 ${overdueBy} 分钟全员未打卡！`
      const res = await dispatchWebhook(
        hh.webhook_platform,
        hh.webhook_url,
        `⏰ 用药超时 ${overdueBy} 分钟无人打卡`,
        `${summary}\n剂量：${task.dosage || '按计划执行'}\n请家人立刻确认并前往 CareLoop 打卡，避免漏服或重复给药。`,
      )

      await env.DB.prepare(
        `INSERT OR IGNORE INTO alert_dispatches (id, household_id, dedupe_key, kind, payload_summary, status)
         VALUES (?, ?, ?, 'overdue_task', ?, ?)`,
      )
        .bind(crypto.randomUUID(), hh.id, dedupeKey, summary, res.ok ? 'sent' : `failed_${res.status}`)
        .run()
    }
  }
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url)
    const cors = getCorsHeaders(request, env)

    if (request.method === 'OPTIONS' && url.pathname.startsWith('/api/')) {
      return new Response(null, { status: 204, headers: cors })
    }

    if (url.pathname.startsWith('/api/')) {
      try {
        return await handleApi(request, env, ctx, cors)
      } catch (err) {
        if (err instanceof HttpError) {
          return jsonResponse({ error: err.message, ...(err.payload || {}) }, err.status, cors)
        }
        console.error(
          JSON.stringify({
            event: 'worker_api_error',
            method: request.method,
            path: url.pathname,
            error: err instanceof Error ? err.message : String(err),
          }),
        )
        return jsonResponse({ error: '服务器开小差了，请稍后重试。' }, 500, cors)
      }
    }

    return env.ASSETS.fetch(request)
  },

  async scheduled(_controller: ScheduledController, env: Env, _ctx: ExecutionContext): Promise<void> {
    console.log(JSON.stringify({ event: 'cron_overdue_scan_start', at: new Date().toISOString() }))
    try {
      await runOverdueCron(env)
    } catch (err) {
      console.error(
        JSON.stringify({
          event: 'cron_overdue_scan_error',
          error: err instanceof Error ? err.message : String(err),
        }),
      )
    }
  },
} satisfies ExportedHandler<Env>
