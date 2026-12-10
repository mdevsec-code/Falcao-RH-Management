/**
 * Formatos de resposta da API. Espelham os serviços de apps/api; quando
 * divergirem, o teste de tipos do build acusa no uso.
 * TODO(ROADMAP): gerar a partir de esquemas de resposta em @falcao-rh/contracts.
 */
import type { CriterionKey, ForeignCandidate, OffboardingItem, ReviewDecision, ReviewScores, ReviewStatus } from '@falcao-rh/contracts'
import type {
  AbsenceKind,
  ApproverKind,
  CONTRACT_TYPES,
  DataScope,
  EMPLOYEE_STATUSES,
  NotificationKind,
  Permission,
  RequestStatus,
  RequestType,
  Role,
} from '@falcao-rh/contracts'

export type EmployeeStatus = (typeof EMPLOYEE_STATUSES)[number]
export type ContractType = (typeof CONTRACT_TYPES)[number]

export type Me = {
  user: { id: string; name: string; email: string }
  tenant: { id: string; name: string; slug: string }
  role: Role
  scope: DataScope
  employeeId: string | null
  permissions: Permission[]
  mfaPending: boolean
  organizations: { tenantId: string; tenantName: string; role: Role }[]
}

export type Page<T> = { items: T[]; total: number; page: number; pageSize: number }

export type EmployeeListItem = {
  id: string
  registration: string
  fullName: string
  socialName: string | null
  email: string | null
  status: EmployeeStatus
  contractType: ContractType
  hireDate: string
  departmentId: string | null
  departmentName: string | null
  positionTitle: string | null
  unitName: string | null
  managerName: string | null
}

export type Address = {
  zip?: string | null
  street?: string | null
  number?: string | null
  complement?: string | null
  district?: string | null
  city?: string | null
  state?: string | null
}

export type EmployeeEvent = {
  id: string
  type: 'hired' | 'data_updated' | 'department_changed' | 'position_changed' | 'manager_changed' | 'status_changed'
  effectiveDate: string
  reason: string | null
  fields: string[]
  actorName: string | null
  createdAt: string
}

export type EmployeeDetail = {
  id: string
  registration: string
  fullName: string
  socialName: string | null
  cpf: string
  birthDate: string | null
  email: string | null
  phone: string | null
  address: Address | null
  departmentId: string | null
  positionId: string | null
  managerId: string | null
  unitId: string | null
  costCenterId: string | null
  hireDate: string
  terminationDate: string | null
  contractType: ContractType
  status: EmployeeStatus
  workSchedule: string | null
  isMasked: boolean
  departmentName: string | null
  positionTitle: string | null
  unitName: string | null
  costCenterName: string | null
  managerName: string | null
  history: EmployeeEvent[]
}

export type Unit = { id: string; name: string; code: string | null; city: string | null; state: string | null }
export type CostCenter = { id: string; code: string; name: string }
export type Position = { id: string; title: string; cbo: string | null; level: string | null }
export type Department = {
  id: string
  name: string
  code: string | null
  parentId: string | null
  parentName: string | null
  managerEmployeeId: string | null
  managerName: string | null
  unitId: string | null
  unitName: string | null
  costCenterId: string | null
  costCenterName: string | null
  headcount: number
}

export type Member = {
  id: string
  userId: string
  name: string
  email: string
  role: Role
  status: 'active' | 'disabled'
  employeeId: string | null
  employeeName: string | null
  createdAt: string
}

export type Dashboard = {
  period: { from: string; to: string }
  headcount: { active: number; onLeave: number; total: number }
  movement: { hires: number; terminations: number; turnover: number | null }
  distribution: Record<'byDepartment' | 'byUnit' | 'byCostCenter', { label: string; total: number }[]>
  trend: { month: string; headcount: number; hires: number; terminations: number }[]
  birthdays: { id: string; name: string; day: number; departmentName: string | null }[]
  recentHires: { id: string; name: string; hireDate: string; departmentName: string | null; positionTitle: string | null }[]
  activity: { id: string; type: EmployeeEvent['type']; effectiveDate: string; createdAt: string; employeeId: string; employeeName: string }[]
  alerts: { key: string; label: string; total: number; href: string }[]
  absence: { absenteeism: number | null; lostDays: number; workdays: number }
  requests: {
    pending: number
    upcomingVacations: { id: string; employeeId: string; name: string; startDate: string; endDate: string; days: number }[]
  }
}

export type RequestItem = {
  id: string
  employeeId: string
  employeeName: string
  departmentName: string | null
  type: RequestType
  absenceKind: AbsenceKind | null
  status: RequestStatus
  startDate: string
  endDate: string
  days: number
  notes: string | null
  createdAt: string
  currentStep: ApproverKind | null
  isRestricted: boolean
}

export type RequestDetail = Omit<RequestItem, 'currentStep'> & {
  documentId: string | null
  decidedAt: string | null
  steps: {
    id: string
    position: number
    approverKind: ApproverKind
    approverName: string | null
    status: 'waiting' | 'pending' | 'approved' | 'rejected' | 'skipped'
    decidedByName: string | null
    decidedAt: string | null
    comment: string | null
  }[]
  canDecide: boolean
  canCancel: boolean
}

export type CalendarItem = Pick<
  RequestItem,
  'id' | 'employeeId' | 'employeeName' | 'departmentName' | 'type' | 'absenceKind' | 'status' | 'startDate' | 'endDate' | 'days' | 'isRestricted'
>

export type VacationBalance = {
  available: number
  periods: {
    start: string
    end: string
    deadline: string
    complete: boolean
    unjustifiedAbsences: number
    entitled: number
    approved: number
    pending: number
    remaining: number
    fractions: number[]
  }[]
}

export type DocumentCategory = {
  id: string
  name: string
  employeeVisible: boolean
  employeeUpload: boolean
  sensitive: boolean
  requiresExpiry: boolean
}

export type DocumentItem = {
  id: string
  title: string
  employeeId: string | null
  employeeName: string | null
  categoryId: string
  categoryName: string
  sensitive: boolean
  expiresAt: string | null
  status: 'active' | 'archived'
  currentVersion: number
  filename: string
  mimeType: string
  sizeBytes: number
  updatedAt: string
}

export type DocumentDetail = {
  id: string
  title: string
  employeeId: string | null
  categoryId: string
  categoryName: string
  sensitive: boolean
  expiresAt: string | null
  status: 'active' | 'archived'
  currentVersion: number
  versions: { version: number; filename: string; mimeType: string; sizeBytes: number; uploadedByName: string | null; createdAt: string }[]
}

export type AppNotification = {
  id: string
  kind: NotificationKind
  title: string
  body: string | null
  link: string | null
  readAt: string | null
  createdAt: string
}

export type OrgSettings = { name: string; legalName: string | null; cnpj: string | null; requireMfaFor: Role[] }
export type ApprovalFlow = { id: string; requestType: RequestType; departmentId: string | null; departmentName: string | null; steps: ApproverKind[] }

export type ImportReport = {
  total: number
  valid: number
  invalid: number
  imported: number
  rows: { line: number; fullName: string; registration: string; errors: string[] }[]
  toCreate: { departments: string[]; positions: string[]; units: string[] }
}

// ---------- recrutamento ----------

export type JobStatus = 'draft' | 'published' | 'paused' | 'closed'

export type JobQuestion = { id: string; kind: 'text' | 'yes_no' | 'choice'; label: string; options: string[] | null; required: boolean }

export type JobListItem = {
  id: string
  title: string
  departmentId: string | null
  departmentName: string | null
  unitId: string | null
  positionId: string | null
  contractType: ContractType
  city: string
  state: string | null
  workMode: 'onsite' | 'site' | 'hybrid'
  salaryMin: number | null
  salaryMax: number | null
  showSalary: boolean
  description: string
  requirements: string
  benefits: string
  openings: number
  hiredCount: number
  managerUserId: string | null
  managerName: string | null
  visibility: 'public' | 'unlisted'
  status: JobStatus
  publishedAt: string | null
  closedAt: string | null
  createdAt: string
  shareUrl: string
  counts: { stages: Record<string, number>; hired: number; rejected: number }
  total: number
}

export type JobDetail = JobListItem & { questions: JobQuestion[] }

export type RecruitmentStage = { id: string; name: string; position: number; isInitial: boolean; openApplications: number }

export type FileScanStatus = 'pending' | 'clean' | 'infected'

export type BoardCard = {
  id: string
  stageId: string | null
  status: 'open' | 'hired' | 'rejected'
  rating: number | null
  createdAt: string
  candidate: { id: string; fullName: string; city: string; state: string }
  tags: string[]
  fileStatus: FileScanStatus | null
}

export type JobBoard = { stages: { id: string; name: string; position: number }[]; cards: BoardCard[]; rejected: BoardCard[] }

export type CandidateListItem = {
  id: string
  fullName: string
  city: string
  state: string
  tags: string[]
  invitedAt: string | null
  lastApplicationAt: string | null
  applications: number
  consentUntil: string | null
  duplicateOf: string[]
}

export type CandidateDetail = {
  id: string
  fullName: string
  email: string
  phone: string
  city: string
  state: string
  cpf: string | null
  linkedin: string | null
  tags: string[]
  foreign: ForeignCandidate | null
  invitedAt: string | null
  canInvite: boolean
  applications: {
    id: string
    jobId: string
    jobTitle: string
    status: 'open' | 'hired' | 'rejected'
    stage: string | null
    rating: number | null
    rejectionReason: string | null
    talentPoolConsent: boolean
    retentionUntil: string | null
    createdAt: string
    notes: { id: string; body: string; authorName: string | null; createdAt: string }[]
  }[]
  files: { id: string; filename: string; sizeBytes: number; scanStatus: FileScanStatus; createdAt: string }[]
}

export type CandidateDuplicate = { id: string; fullName: string; email: string; city: string; state: string; createdAt: string }

export type ApplicationDetail = {
  id: string
  jobId: string
  jobTitle: string
  status: 'open' | 'hired' | 'rejected'
  stageId: string | null
  rating: number | null
  rejectionReason: string | null
  talentPoolConsent: boolean
  createdAt: string
  candidate: { id: string; fullName: string; email: string; phone: string; city: string; state: string; linkedin: string | null; tags: string[]; cpf?: string | null }
  answers: { questionId: string; label: string; value: string }[]
  events: { id: string; fromLabel: string | null; toLabel: string | null; outcome: 'hired' | 'rejected' | 'reopened' | null; note: string | null; actorName: string | null; createdAt: string }[]
  notes: { id: string; body: string; authorName: string | null; createdAt: string }[]
  file: { id: string; filename: string; sizeBytes: number; scanStatus: FileScanStatus; createdAt: string } | null
  otherApplications?: { id: string; jobTitle: string; stage: string; createdAt: string }[]
}

// ---------- avaliação de desempenho e desligamentos ----------

export type ReviewListItem = {
  id: string
  employeeId: string
  employeeName: string
  departmentName: string | null
  periodStart: string
  periodEnd: string
  reviewDate: string
  evaluatorName: string
  status: ReviewStatus
  decision: ReviewDecision | null
  average: number | null
}

export type ReviewEmployee = {
  fullName: string
  registration: string
  cpf: string
  departmentName: string | null
  positionTitle: string | null
  hireDate: string
}

export type ReviewDetail = {
  id: string
  employeeId: string
  evaluatorName: string
  periodStart: string
  periodEnd: string
  reviewDate: string
  status: ReviewStatus
  scores: ReviewScores
  strengths: string
  improvements: string
  pdi: string
  developmentAction: string
  decision: ReviewDecision | null
  justification: string
  finalizedAt: string | null
  average: number | null
  employee: ReviewEmployee
}

export type PerformanceSummary = {
  finalized: number
  average: number | null
  byCriterion: { key: CriterionKey; average: number | null }[]
  byDepartment: { departmentId: string | null; name: string; average: number; count: number }[]
  decisions: Record<ReviewDecision, number>
  monthly: { month: string; average: number; count: number }[]
  probationDue: { employeeId: string; fullName: string; hireDate: string; milestone: 45 | 90; dueDate: string }[]
}

export type OffboardingRow = {
  employeeId: string
  fullName: string
  registration: string
  departmentName: string | null
  terminationDate: string | null
  reviewId: string | null
  items: { key: OffboardingItem; doneAt: string | null; note: string }[]
  done: number
  total: number
}
