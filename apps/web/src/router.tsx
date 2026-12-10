import { createRootRoute, createRoute, createRouter, lazyRouteComponent, Outlet, redirect } from '@tanstack/react-router'
import { z } from 'zod'

import { can, EMPLOYEE_STATUSES, type Permission } from '@falcao-rh/contracts'

import { AppShell } from './components/app-shell'
import { ErrorState, Skeleton, SkeletonGroup, SkeletonKpis, SkeletonPanel } from './components/ui/layout'
import { ApiError } from './lib/api'
import { meQuery, queryClient } from './lib/queries'
import { LoginPage } from './pages/login'
import { SetPasswordPage } from './pages/set-password'

// Telas internas carregam sob demanda: o login não baixa gráficos nem formulários.
const rootRoute = createRootRoute({ component: Outlet })

const loginRoute = createRoute({ getParentRoute: () => rootRoute, path: '/entrar', component: LoginPage })

// Página pública de vagas: fora da área autenticada e em pacote próprio (não
// baixa nada do sistema interno).
const careersRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/vagas/$empresa',
  component: lazyRouteComponent(() => import('./public/careers'), 'CareersPage'),
})
const publicJobRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/vagas/$empresa/$token',
  component: lazyRouteComponent(() => import('./public/job-page'), 'JobPage'),
})
const candidatePrivacyRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/vagas/privacidade/$token',
  component: lazyRouteComponent(() => import('./public/privacy'), 'PrivacyPage'),
})

export const setPasswordRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/definir-senha',
  validateSearch: z.object({ token: z.string().optional(), error: z.string().optional() }),
  component: SetPasswordPage,
})

/** Área autenticada: sem sessão, vai para o login. */
const appRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: 'app',
  beforeLoad: async () => {
    try {
      await queryClient.ensureQueryData(meQuery)
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) throw redirect({ to: '/entrar' })
      throw error
    }
  },
  component: () => (
    <AppShell>
      <Outlet />
    </AppShell>
  ),
  errorComponent: ({ error }) => (
    <div className="mx-auto mt-24 max-w-lg px-4">
      <ErrorState error={error} />
    </div>
  ),
})

const guard = (permission: Permission) => async () => {
  const me = await queryClient.ensureQueryData(meQuery)
  if (!can(me.role, permission)) throw redirect({ to: '/' })
}

/** Impressos (PDF): folha limpa, sem o menu, mas só com sessão. */
const admissionDocumentsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/impressos/documentos-admissao/$id',
  beforeLoad: async () => {
    try {
      const me = await queryClient.ensureQueryData(meQuery)
      if (!can(me.role, 'recruitment.read')) throw redirect({ to: '/' })
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) throw redirect({ to: '/entrar' })
      throw error
    }
  },
  component: lazyRouteComponent(() => import('./pages/print/admission-documents'), 'AdmissionDocumentsPage'),
})

const performanceReviewPrintRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/impressos/avaliacao/$id',
  beforeLoad: async () => {
    try {
      const me = await queryClient.ensureQueryData(meQuery)
      if (!can(me.role, 'performance.read')) throw redirect({ to: '/' })
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) throw redirect({ to: '/entrar' })
      throw error
    }
  },
  component: lazyRouteComponent(() => import('./pages/print/performance-review'), 'PerformanceReviewPrintPage'),
})

const indexRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/',
  beforeLoad: async () => {
    const me = await queryClient.ensureQueryData(meQuery)
    throw redirect({ to: can(me.role, 'dashboard.view') ? '/painel' : '/meu-cadastro' })
  },
})

const dashboardRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/painel',
  beforeLoad: guard('dashboard.view'),
  component: lazyRouteComponent(() => import('./pages/dashboard'), 'DashboardPage'),
})

export const employeesSearch = z.object({
  q: z.string().optional(),
  status: z.enum(EMPLOYEE_STATUSES).optional(),
  departmentId: z.string().optional(),
  page: z.number().int().min(1).optional(),
})

export const employeesRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/colaboradores',
  validateSearch: employeesSearch,
  beforeLoad: guard('employees.read'),
  component: lazyRouteComponent(() => import('./pages/employees'), 'EmployeesPage'),
})

export const employeeDetailRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/colaboradores/$id',
  beforeLoad: guard('employees.read'),
  component: lazyRouteComponent(() => import('./pages/employee-detail'), 'EmployeeDetailPage'),
})

const recruitmentRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/recrutamento',
  beforeLoad: guard('recruitment.read'),
  component: lazyRouteComponent(() => import('./pages/recruitment'), 'RecruitmentPage'),
})

const benefitsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/beneficios',
  validateSearch: z.object({ tab: z.enum(['apuracao', 'colaboradores', 'planos']).optional(), apuracao: z.string().optional() }),
  beforeLoad: guard('benefits.read'),
  component: lazyRouteComponent(() => import('./pages/benefits'), 'BenefitsPage'),
})

const recruitmentInsightsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/recrutamento/painel',
  beforeLoad: guard('recruitment.manage'),
  component: lazyRouteComponent(() => import('./pages/recruitment-insights'), 'RecruitmentInsightsPage'),
})

const jobBoardRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/recrutamento/vagas/$id',
  beforeLoad: guard('recruitment.read'),
  component: lazyRouteComponent(() => import('./pages/job-board'), 'JobBoardPage'),
})

const careersEditorRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/recrutamento/pagina-de-vagas',
  beforeLoad: guard('recruitment.manage'),
  component: lazyRouteComponent(() => import('./pages/careers-editor'), 'CareersEditorPage'),
})

const talentPoolRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/talentos',
  beforeLoad: guard('talent_pool.read'),
  component: lazyRouteComponent(() => import('./pages/talent-pool'), 'TalentPoolPage'),
})

const foreignWorkersRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/recrutamento/estrangeiros',
  beforeLoad: guard('talent_pool.read'),
  component: lazyRouteComponent(() => import('./pages/foreign-workers'), 'ForeignWorkersPage'),
})

/** Admissão digital: pública, o novo colaborador entra só com o link. */
const admissionRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/admissao/$token',
  component: lazyRouteComponent(() => import('./pages/admission'), 'AdmissionPage'),
})

const mobilityRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/mobilidade',
  validateSearch: z.object({ tab: z.enum(['visao', 'colaboradores', 'mobilidade', 'fretado', 'cidades', 'indicadores', 'qualidade', 'atualizar']).optional() }),
  beforeLoad: guard('transport.read'),
  component: lazyRouteComponent(() => import('./pages/mobility'), 'MobilityPage'),
})

const structureRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/estrutura',
  beforeLoad: guard('org.read'),
  component: lazyRouteComponent(() => import('./pages/structure'), 'StructurePage'),
})

const portalRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/meu-cadastro',
  beforeLoad: guard('self.read'),
  component: lazyRouteComponent(() => import('./pages/portal'), 'PortalPage'),
})

const accountRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/minha-conta',
  component: lazyRouteComponent(() => import('./pages/account'), 'AccountPage'),
})

const requestsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/solicitacoes',
  validateSearch: z.object({ id: z.string().optional(), tab: z.enum(['fila', 'todas', 'calendario']).optional() }),
  beforeLoad: guard('requests.read'),
  component: lazyRouteComponent(() => import('./pages/requests'), 'RequestsPage'),
})

const myRequestsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/minhas-solicitacoes',
  beforeLoad: guard('self.request'),
  component: lazyRouteComponent(() => import('./pages/my-requests'), 'MyRequestsPage'),
})

const documentsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/documentos',
  validateSearch: z.object({ id: z.string().optional(), expiring: z.coerce.number().optional() }),
  beforeLoad: guard('documents.read'),
  component: lazyRouteComponent(() => import('./pages/documents'), 'DocumentsPage'),
})

const settingsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/configuracoes',
  beforeLoad: guard('settings.manage'),
  component: lazyRouteComponent(() => import('./pages/settings'), 'SettingsPage'),
})

const accessRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/acessos',
  beforeLoad: guard('users.manage'),
  component: lazyRouteComponent(() => import('./pages/access'), 'AccessPage'),
})

const routeTree = rootRoute.addChildren([
  loginRoute,
  careersRoute,
  publicJobRoute,
  candidatePrivacyRoute,
  setPasswordRoute,
  admissionDocumentsRoute,
  performanceReviewPrintRoute,
  admissionRoute,
  appRoute.addChildren([
    indexRoute,
    dashboardRoute,
    employeesRoute,
    employeeDetailRoute,
    structureRoute,
    recruitmentRoute,
    careersEditorRoute,
    talentPoolRoute,
    foreignWorkersRoute,
    mobilityRoute,
    benefitsRoute,
    recruitmentInsightsRoute,
    jobBoardRoute,
    portalRoute,
    accessRoute,
    accountRoute,
    requestsRoute,
    myRequestsRoute,
    documentsRoute,
    settingsRoute,
  ]),
])

/** Enquanto a tela é baixada: a moldura da página, nunca um vazio. */
function PagePending() {
  return (
    <SkeletonGroup className="flex flex-col gap-5">
      <Skeleton className="h-3 w-32 rounded-full" />
      <Skeleton className="h-12 w-72" />
      <Skeleton className="h-4 w-96 max-w-full rounded-full" />
      <SkeletonKpis count={3} className="mt-3 grid gap-5 md:grid-cols-3" />
      <SkeletonPanel rows={4} index={3} />
    </SkeletonGroup>
  )
}

export const router = createRouter({
  routeTree,
  defaultPreload: 'intent',
  defaultPendingComponent: PagePending,
  defaultPendingMs: 150,
})

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router
  }
}
