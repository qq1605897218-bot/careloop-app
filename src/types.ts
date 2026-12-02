export type ProfileKind = 'pet_cat' | 'pet_dog' | 'senior' | 'family'

export type TaskCategory = 'medication' | 'deworm' | 'vaccine' | 'measurement' | 'recheck' | 'care'

export type TaskScheduleType = 'daily' | 'periodic'

export type TaskSlotLabel = 'morning' | 'noon' | 'evening' | 'bedtime' | 'periodic'

export type VitalStatus = 'normal' | 'low' | 'high' | 'critical'

export type VitalSource = 'manual' | 'apple_health' | 'health_connect' | 'ble_device' | 'shortcuts_api'

export type WebhookPlatform = 'generic' | 'feishu' | 'dingtalk' | 'wecom' | 'bark'

export type UserInfo = {
  id: string
  email: string
  displayName: string
  createdAt?: string
}

export type HouseholdMember = {
  userId: string
  email: string
  displayName: string
  nickname: string
  role: 'admin' | 'caregiver'
  joinedAt: string
}

export type HouseholdInfo = {
  id: string
  name: string
  inviteCode: string
  calendarToken: string
  calendarUrl: string
  timezone: string
  overdueMinutes: number
  webhookUrl: string
  webhookPlatform: WebhookPlatform
  webhookEnabled: boolean
  role: 'admin' | 'caregiver'
  members: HouseholdMember[]
}

export type CareProfile = {
  id: string
  householdId: string
  kind: ProfileKind
  name: string
  speciesLabel: string
  birthYear: number | null
  gender: string
  avatarEmoji: string
  weightBaselineKg: number | null
  allergies: string
  conditions: string
  doctorInfo: string
  emergencyNote: string
  shareSlug: string | null
  shareEnabled: boolean
  createdAt: string
  updatedAt: string
}

export type TaskCheckin = {
  id: string
  taskId: string
  profileId: string
  actorUserId: string
  actorName: string
  localDate: string
  checkedAt: string
  doseNote: string
  forcedOverride: boolean
}

export type CareTask = {
  id: string
  householdId: string
  profileId: string
  title: string
  category: TaskCategory
  dosage: string
  scheduleType: TaskScheduleType
  slotLabel: TaskSlotLabel
  dueTime: string
  intervalDays: number | null
  nextDueDate: string | null
  guardHours: number
  stockRemaining: number | null
  stockUnit: string
  stockAlertThreshold: number
  notes: string
  isActive: boolean
  todayCheckins: TaskCheckin[]
  lastCheckin: TaskCheckin | null
}

export type VitalLog = {
  id: string
  householdId: string
  profileId: string
  metricKey: string
  value: number
  unit: string
  status: VitalStatus
  source: VitalSource
  deviceName: string
  note: string
  recordedAt: string
  recordedByName: string
}

export type DeviceTokenInfo = {
  id: string
  label: string
  tokenPrefix: string
  lastUsedAt: string | null
  createdAt: string
}

export type WorkspacePayload = {
  user: UserInfo | null
  isPlatformAdmin?: boolean
  isDemoSession?: boolean
  household: HouseholdInfo | null
  profiles: CareProfile[]
  tasks: CareTask[]
  vitals: VitalLog[]
  deviceTokens: DeviceTokenInfo[]
  serverDate: string
  serverTimeHm: string
}

export type AdminOverviewPayload = {
  counts: {
    users: number
    households: number
    profiles: number
    tasks: number
    checkins: number
    vitals: number
    alerts: number
  }
  users: Array<{
    id: string
    email: string
    displayName: string
    createdAt: string
    lastLoginAt: string | null
  }>
  households: Array<{
    id: string
    name: string
    inviteCode: string
    memberCount: number
    profileCount: number
    overdueMinutes: number
    webhookEnabled: boolean
    webhookPlatform: string
    createdAt: string
  }>
  recentVitals: Array<{
    id: string
    householdName: string
    profileName: string
    metricKey: string
    value: number
    unit: string
    status: string
    source: string
    deviceName: string
    recordedAt: string
  }>
  recentAlerts: Array<{
    id: string
    householdName: string
    kind: string
    payloadSummary: string
    status: string
    createdAt: string
  }>
}

export type DoubleDoseConflict = {
  code: 'DOUBLE_DOSE_GUARD'
  message: string
  guardHours: number
  minutesAgo: number
  lastCheckin: TaskCheckin
}

export type SharedSummaryPayload = {
  profile: CareProfile
  householdName: string
  generatedAt: string
  adherence7dPercent: number
  activeTasks: Array<{
    title: string
    category: TaskCategory
    dosage: string
    dueTime: string
    scheduleType: TaskScheduleType
    nextDueDate: string | null
    recentCheckins7d: number
    lastCheckedAt: string | null
    lastActorName: string | null
  }>
  latestVitals: VitalLog[]
  abnormalVitals: VitalLog[]
  recentLogs: Array<{
    taskTitle: string
    actorName: string
    checkedAt: string
    doseNote: string
  }>
}
