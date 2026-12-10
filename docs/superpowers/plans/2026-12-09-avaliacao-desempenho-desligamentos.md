# Avaliação de desempenho, painel de desempenho e desligamentos — plano

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Avaliação de experiência com notas 1–5 que gera o formulário bilíngue preenchido, painel de desempenho e checklist de desligamento, tudo em abas do Painel.

**Architecture:** Dois módulos novos na API (`performance`, `offboarding`) no padrão de `benefits` (service + routes, `tenantTx`, `requirePermission`, `audit`), duas tabelas com RLS, constantes e zod em `packages/contracts`. Na web, `pages/dashboard.tsx` ganha abas; cada aba é um arquivo em `apps/web/src/features/dashboard/`; impressão em `pages/print/performance-review.tsx` no padrão de `admission-documents.tsx`.

**Tech Stack:** Fastify + fastify-type-provider-zod, Drizzle + PGlite nos testes, Vitest, React 19, TanStack Router/Query, Tailwind 4, recharts.

**Spec:** `docs/superpowers/specs/2026-12-09-avaliacao-desempenho-desligamentos-design.md`

## Global Constraints

- Nenhuma dependência nova.
- Critérios, ordem e rótulos pt/zh exatamente como no spec (15 critérios, 4 pareceres, 7 itens de checklist).
- Nota: inteiro 1–5. Finalizar exige as 15 notas, `periodEnd >= periodStart`, `evaluatorName`, `decision`; `justification` (≥ 3 caracteres) obrigatória quando `decision !== 'keep'`.
- Avaliação `finalized` é imutável no serviço **e** no banco (trigger).
- Permissões: `performance.read`, `performance.manage` → admin, hr (escopo `all`) e manager (escopo `team`). Desligamentos usam `employees.terminate`.
- CPF mascarado (`maskCpf`) para quem não tem `employees.read_sensitive`, inclusive no snapshot impresso.
- Toda mutação grava `audit(tx, ctx, …)` sem valores pessoais no log.
- UI em pt-BR; textos novos também em `i18n/en.json` e `i18n/zh.json`. Animações seguem ADR-0012 (reduced motion, < 1 s).
- Migrações: `0019_performance_offboarding.sql` (gerada) e `0020_performance_offboarding_security.sql` (manual), modelo de `0018_benefits_security.sql`.

## Review Focus

1. Gestor tentando abrir/criar avaliação de alguém fora da equipe → 404, não 403 (não revela existência). Teste na Task 3.
2. Finalizar duas vezes, ou PATCH depois de finalizar → 409 `Avaliação finalizada não pode ser alterada.`. Teste na Task 3.
3. Ficha muda (cargo/departamento) depois de finalizar → impressão continua com os dados do snapshot. Teste na Task 3.
4. Pessoa admitida há 44, 45, 89, 90, 120 dias → só os marcos 45/90 sem avaliação finalizada aparecem em "experiência vencendo" (janela: marco ≤ hoje + 15 dias e admissão ≤ 120 dias atrás). Teste na Task 4.
5. Desmarcar item do checklist → `done_at` volta a nulo e o progresso cai; marcar item de pessoa ativa sem parecer `terminate` → 404. Teste na Task 5.

---

### Task 1: Contratos — critérios, pareceres, checklist, esquemas e permissões

**Files:**
- Create: `packages/contracts/src/performance.ts`
- Modify: `packages/contracts/src/index.ts` (exportar), `packages/contracts/src/permissions.ts` (2 permissões novas)
- Test: `packages/contracts/src/performance.test.ts`

**Interfaces:**
- Produces:
  - `PERFORMANCE_CRITERIA: readonly { key: CriterionKey; group: 'core' | 'technical'; pt: string; zh: string }[]` (15, na ordem do spec)
  - `type CriterionKey` (união das 15 chaves)
  - `REVIEW_DECISIONS = ['keep','training','reassess_90','terminate'] as const`, `REVIEW_DECISION_LABELS: Record<ReviewDecision, { pt: string; zh: string }>`
  - `REVIEW_STATUSES = ['draft','finalized'] as const`
  - `OFFBOARDING_ITEMS: readonly { key: OffboardingItem; label: string }[]` (7, ordem e rótulos do spec), chaves: `aso_exam`, `notice`, `termination_signed`, `ppe_returned`, `access_revoked`, `guides_delivered`, `benefits_closed`; `type OffboardingItem`
  - `reviewDraftInput` (zod): `{ employeeId: uuid; periodStart: iso date; periodEnd: iso date; reviewDate: iso date; evaluatorName: string(1..120); scores: Partial<Record<CriterionKey, { score: 1..5 | null; note: string(≤500) }>>; strengths, improvements, pdi, developmentAction: string(≤2000) default ''; decision: ReviewDecision | null; justification: string(≤2000) default '' }`
  - `reviewUpdateInput = reviewDraftInput.omit({ employeeId: true }).partial()`
  - `reviewFinalizeCheck(review): string | null` — mensagem do primeiro problema ou `null`
  - `reviewAverage(scores): number | null` — média das notas preenchidas, 2 casas
  - `offboardingItemInput` (zod): `{ done: boolean; doneAt: iso date | null; note: string(≤500) default '' }`

- [ ] **Step 1: Write the failing test** — `performance.test.ts`:
  - `tem 15 critérios na ordem do formulário`: `PERFORMANCE_CRITERIA.map(c => c.key)` igual a `['quality','productivity','punctuality','attendance','organization','commitment','teamwork','communication','initiative','safety','technical_knowledge','execution_quality','tool_use','procedures','equipment_care']`; 10 `core`, 5 `technical`; `find(k==='safety').pt === 'Cumprimento das normas de segurança'`, `.zh === '符合安全标准'`.
  - `média ignora notas vazias`: `reviewAverage({ quality:{score:5,note:''}, productivity:{score:4,note:''}, punctuality:{score:null,note:''} }) === 4.5`; `reviewAverage({}) === null`.
  - `finalizar exige tudo`: com 14 notas → mensagem contendo `'Preencha a nota de'`; com 15 notas e `decision: null` → `'Escolha o parecer do gestor.'`; `decision: 'terminate'` e `justification: ''` → `'Justifique o parecer.'`; `periodEnd < periodStart` → `'O período termina antes de começar.'`; completo com `keep` → `null`.
  - `nota fora de 1–5 é recusada`: `reviewDraftInput.safeParse({... scores:{quality:{score:6,note:''}}}).success === false`; idem `0` e `3.5`.
  - `permissões`: `can('manager','performance.manage') === true`, `can('employee','performance.read') === false`, `can('hr','performance.read') === true`.
- [ ] **Step 2: Run** `npx vitest run src/performance.test.ts` em `packages/contracts` → FAIL (módulo não existe).
- [ ] **Step 3: Implement** `performance.ts` e as permissões (adicionar `'performance.read','performance.manage'` a `PERMISSIONS`, ao `hr` e ao `manager`).
- [ ] **Step 4: Run** o teste e `npm run typecheck -w packages/contracts` → PASS. Rode também `npm run test -w packages/contracts` (o teste existente da matriz de permissões pode precisar do novo par; ajuste-o).
- [ ] **Step 5: Commit** `feat(contracts): critérios, pareceres e checklist de desligamento`

### Task 2: Banco — tabelas, RLS e trigger de imutabilidade

**Files:**
- Create: `apps/api/src/db/schema/performance.ts`; `apps/api/migrations/0019_performance_offboarding.sql` (via `npm run db:generate -- --name performance_offboarding`); `apps/api/migrations/0020_performance_offboarding_security.sql` (via `npx drizzle-kit generate --custom --name performance_offboarding_security`, em `apps/api`)
- Modify: `apps/api/src/db/schema/index.ts`; `apps/api/test/tenant-isolation.test.ts`; `docs/DATABASE.md` (tabela de migrações + 2 linhas na tabela Domínio)

**Interfaces:**
- Consumes: `REVIEW_STATUSES`, `REVIEW_DECISIONS`, `OFFBOARDING_ITEMS` (Task 1).
- Produces (Drizzle):
  - `performanceReviews`: `id, tenantId, employeeId (fk employees cascade), evaluatorUserId (uuid, nullable), evaluatorName text, periodStart date, periodEnd date, reviewDate date, status enum review_status default 'draft', scores jsonb $type<Partial<Record<CriterionKey,{score:number|null;note:string}>>> default {}, strengths/improvements/pdi/developmentAction text default '', decision enum review_decision nullable, justification text default '', employeeSnapshot jsonb $type<ReviewSnapshot> nullable, finalizedAt timestamptz, finalizedBy uuid, createdAt, updatedAt`; índice `(tenantId, employeeId, reviewDate)`.
  - `ReviewSnapshot = { fullName; registration; cpf; departmentName: string|null; positionTitle: string|null; hireDate }` (exportado do schema).
  - `offboardingItems`: `id, tenantId, employeeId, item enum offboarding_item, doneAt date nullable, doneBy uuid nullable, note text default '', createdAt, updatedAt`; unique `(tenantId, employeeId, item)`.
- `0020`: `GRANT SELECT, INSERT, UPDATE, DELETE` nas duas tabelas para `falcao_app`; RLS `tenant_isolation` (loop igual a `0018`); `UNIQUE (tenant_id, id)` onde precisar; FKs compostas `(tenant_id, employee_id) → employees(tenant_id, id) ON DELETE CASCADE`; `CHECK (period_end >= period_start)`; função + trigger `performance_reviews_lock` `BEFORE UPDATE OR DELETE` que lança exceção `'avaliação finalizada é imutável'` quando `OLD.status = 'finalized'`.

- [ ] **Step 1: Write the failing test** — em `tenant-isolation.test.ts`, novo `it('isola avaliações e checklist de desligamento')` no mesmo estilo do arquivo: insere uma avaliação e um item na empresa B por operação de sistema; `asA` lê `performanceReviews` e `offboardingItems` → `[]`; `asA` inserindo com `tenantId` de B → rejeita. E novo `it('avaliação finalizada não muda nem no banco')`: insere avaliação `status:'finalized'` direto, `update(...).set({ strengths:'x' })` → rejeita com `/imutável/`; `delete` → rejeita.
- [ ] **Step 2: Run** `npx vitest run test/tenant-isolation.test.ts` em `apps/api` → FAIL.
- [ ] **Step 3: Implement** schema, gere `0019`, revise, escreva `0020`.
- [ ] **Step 4: Run** o teste → PASS; `npm run typecheck -w apps/api` → PASS.
- [ ] **Step 5: Commit** `feat(api): tabelas de avaliação e desligamento com RLS`

### Task 3: API de avaliações (CRUD, finalizar, escopo, snapshot)

**Files:**
- Create: `apps/api/src/modules/performance/performance.service.ts`, `performance.routes.ts`
- Modify: `apps/api/src/app.ts` (registrar `performanceRoutes(deps)`)
- Test: `apps/api/test/performance.test.ts`

**Interfaces:**
- Consumes: `scopeCondition(ctx)` de `employees.service.ts` (exportado), `maskCpf`, `audit`, `notFound/conflict/badRequest` de `lib/errors.ts`, zod da Task 1.
- Produces (rotas, `/api/v1`):
  - `GET /performance/reviews?employeeId&status` → `ReviewListItem[]` = `{ id, employeeId, employeeName, departmentName, periodStart, periodEnd, reviewDate, evaluatorName, status, decision, average }` ordenado por `reviewDate desc`
  - `GET /performance/reviews/:id` → `ReviewDetail` = linha completa + `employee: ReviewSnapshot` (snapshot se finalizada, senão dados atuais), CPF mascarado conforme permissão
  - `POST /performance/reviews` (body `reviewDraftInput`) → 201 `ReviewDetail`; `evaluatorUserId = ctx.userId`
  - `PATCH /performance/reviews/:id` (body `reviewUpdateInput`) → `ReviewDetail`; 409 se finalizada
  - `POST /performance/reviews/:id/finalize` → `ReviewDetail`; 400 com a mensagem de `reviewFinalizeCheck`; 409 se já finalizada; grava `employeeSnapshot`, `finalizedAt`, `finalizedBy`
  - `DELETE /performance/reviews/:id` → 204; 409 se finalizada
  - Leitura: `performance.read`; escrita: `performance.manage`. Pessoa fora do escopo → 404 `Colaborador não encontrado.` / `Avaliação não encontrada.`
  - Audit: `performance_review.created|updated|finalized|deleted`, `entity: 'performance_review'`.

- [ ] **Step 1: Write the failing test** — `performance.test.ts` com `seedTenant('desempenho', ['admin','hr','manager'])` e `seedTenant('desempenho-b', ['hr'])`; gestor ligado a uma ficha com subordinado (como em `employees-rbac.test.ts:48-57`) e uma pessoa fora da equipe. Casos:
  - `RH cria rascunho, edita e finaliza`: POST 201, `status:'draft'`; PATCH `strengths` 200; finalize com 15 notas e `keep` → 200, `status:'finalized'`, `finalizedAt` preenchido.
  - `finalizar incompleto explica o que falta`: 14 notas → 400, `json().message` contém `'Preencha a nota de'`.
  - `finalizada não muda`: PATCH → 409; finalize de novo → 409; DELETE → 409.
  - `snapshot mantém dados da época`: após finalizar, PATCH na ficha (`/employees/:id`) mudando `positionId`/nome do cargo; GET da avaliação → `employee.positionTitle` antigo.
  - `gestor avalia só a equipe`: POST para subordinado → 201; POST para pessoa fora → 404; GET lista do gestor não traz avaliação de fora; GET de avaliação de fora → 404.
  - `gestor vê CPF mascarado`: GET como manager → `employee.cpf` diferente do real e contém `'*'`; como hr → CPF completo.
  - `outra empresa não enxerga`: hr da B GET `/performance/reviews/:id` da A → 404.
  - `colaborador sem permissão`: rota com perfil sem `performance.read` → 403 (use `seedTenant` com `employee`).
- [ ] **Step 2: Run** `npx vitest run test/performance.test.ts` → FAIL.
- [ ] **Step 3: Implement** service e routes no padrão de `benefits.routes.ts`. Exporte `scopeCondition` se ainda não estiver exportado (já está, linha 29).
- [ ] **Step 4: Run** o teste → PASS; `npm run typecheck -w apps/api`.
- [ ] **Step 5: Commit** `feat(api): avaliações de desempenho com histórico imutável`

### Task 4: API — resumo do painel de desempenho

**Files:**
- Modify: `performance.service.ts`, `performance.routes.ts`
- Test: `apps/api/test/performance.test.ts` (novo `describe`)

**Interfaces:**
- Produces:
  - `probationDue(hireDate: string, today: string, reviews: { reviewDate: string }[]): { milestone: 45 | 90; dueDate: string } | null` (exportada, pura): marco = admissão + 45 ou + 90 dias; devolve o primeiro marco com `dueDate <= today + 15 dias` que não tenha avaliação finalizada com `reviewDate >= dueDate - 15 dias`; `null` se admissão há mais de 120 dias.
  - `GET /performance/summary?from&to&departmentId` (`performance.read`, escopo aplicado) → `PerformanceSummary = { finalized: number; average: number|null; byCriterion: { key: CriterionKey; average: number|null }[]; byDepartment: { departmentId: string|null; name: string; average: number; count: number }[]; decisions: Record<ReviewDecision, number>; monthly: { month: 'YYYY-MM'; average: number; count: number }[]; probationDue: { employeeId; fullName; hireDate; milestone: 45|90; dueDate }[] }` — só avaliações `finalized` com `reviewDate` no período (padrão: últimos 12 meses).

- [ ] **Step 1: Write the failing test**:
  - `marcos da experiência` (unit): com `today='2026-12-09'`: admissão `'2026-10-25'` (45 dias = `'2026-12-09'`) → `{ milestone:45, dueDate:'2026-12-09' }`; `'2026-11-10'` (45º dia `'2026-12-25'`, dentro de 15 dias) → milestone 45; `'2026-11-20'` → `null`; `'2026-09-10'` sem avaliações → milestone 45 (atrasado); mesmo com avaliação `reviewDate:'2026-10-20'` → milestone 90 (`'2026-12-09'`); `'2026-08-01'` → `null` (> 120 dias).
  - `resumo calcula médias`: duas finalizadas (todas 4 e todas 2, pareceres `keep` e `terminate`) → `average 3`, `byCriterion[0].average 3`, `decisions.keep 1`, `decisions.terminate 1`, rascunho não conta.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement** `probationDue` e a consulta (médias por critério em SQL com `jsonb_each` ou em memória sobre as linhas do período — o volume é pequeno; escolha em memória, mais simples).
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(api): resumo do painel de desempenho e marcos da experiência`

### Task 5: API de desligamentos (lista + checklist)

**Files:**
- Create: `apps/api/src/modules/offboarding/offboarding.service.ts`, `offboarding.routes.ts`
- Modify: `apps/api/src/app.ts`
- Test: `apps/api/test/offboarding.test.ts`

**Interfaces:**
- Produces:
  - `GET /offboarding` (`employees.terminate`) → `{ scheduled: OffboardingRow[]; terminated: OffboardingRow[] }`, `OffboardingRow = { employeeId; fullName; registration; departmentName: string|null; terminationDate: string|null; reviewId: string|null; items: { key: OffboardingItem; doneAt: string|null; note: string }[]; done: number; total: 7 }`. `scheduled` = ativos cuja avaliação finalizada mais recente tem `decision:'terminate'`; `terminated` = `status:'terminated'`, ordenado por `terminationDate desc`. `items` sempre traz os 7, na ordem de `OFFBOARDING_ITEMS`.
  - `PUT /offboarding/:employeeId/items/:item` (body `offboardingItemInput`) → `OffboardingRow`; upsert; `done:false` zera `doneAt`/`doneBy`; `done:true` sem `doneAt` usa hoje; 404 se a pessoa não está em nenhuma das listas. Audit `offboarding_item.updated` com `metadata: { item, done }`.

- [ ] **Step 1: Write the failing test** — `offboarding.test.ts`:
  - `lista desligados com os 7 itens`: desliga pessoa via `POST /employees/:id/status` (rota existente, body `employeeStatusChange` de contracts: `{ status:'terminated', effectiveDate, reason }`); GET → `terminated[0].items.length === 7`, `done === 0`.
  - `programado após parecer de desligamento`: finaliza avaliação `terminate` de pessoa ativa → aparece em `scheduled`.
  - `marca e desmarca`: PUT `aso_exam` `{done:true,doneAt:'2026-12-01'}` → `done 1`; PUT `{done:false}` → `done 0`, `doneAt null`.
  - `pessoa ativa sem parecer` → PUT 404. `gestor` → 403. `outra empresa` → 404.
- [ ] **Step 2–4:** run → FAIL, implementar, run → PASS.
- [ ] **Step 5: Commit** `feat(api): checklist de desligamento`

### Task 6: Dados de demonstração

**Files:**
- Modify: `apps/api/src/db/demo-data.ts`
- Test: `apps/api/test/demo-data.test.ts` (já existe; acrescentar asserções)

- [ ] **Step 1:** acrescentar ao teste: após o seed demo, existem ≥ 6 avaliações finalizadas, ≥ 1 rascunho, ≥ 1 com `decision:'terminate'` em pessoa ativa, ≥ 2 desligados com checklist parcial (alguns itens feitos), e ≥ 1 pessoa admitida há 40–90 dias sem avaliação (para "experiência vencendo").
- [ ] **Step 2:** run → FAIL. **Step 3:** gerar os dados no estilo do arquivo (notas variadas, observações curtas realistas de obra, snapshot preenchido). **Step 4:** run → PASS.
- [ ] **Step 5: Commit** `feat(api): avaliações e desligamentos na demonstração`

### Task 7: Web — abas do Painel e aba Avaliações

**Files:**
- Create: `apps/web/src/features/dashboard/reviews-tab.tsx`, `apps/web/src/features/dashboard/review-drawer.tsx`
- Modify: `apps/web/src/pages/dashboard.tsx` (abas), `apps/web/src/router.tsx` (search param `aba`), `apps/web/src/lib/types.ts` (`ReviewListItem`, `ReviewDetail`, `PerformanceSummary`, `OffboardingRow` espelhando as Tasks 3–5)

**Interfaces:**
- Consumes: rotas da Task 3; `PERFORMANCE_CRITERIA`, `REVIEW_DECISION_LABELS`, `reviewAverage`, `reviewFinalizeCheck` de contracts.
- Produces: `DashboardTab = 'geral' | 'avaliacoes' | 'desempenho' | 'desligamentos'`; `dashboard.tsx` renderiza `Segmented<DashboardTab>` abaixo do `PageHeader`; conteúdo atual vira a aba `geral` sem mudança; aba mostrada só com `useCan('performance.read')` (avaliações/desempenho) e `useCan('employees.terminate')` (desligamentos); os filtros de período/unidade do header só aparecem na aba `geral`.

- [ ] **Step 1:** `reviews-tab.tsx`: `DataTable` com pessoa, período, avaliador, média (1 casa), parecer, situação (chip Rascunho/Finalizada); filtros pessoa (select do escopo) e situação; botão "Nova avaliação" (`performance.manage`). Linha → abre `ReviewDrawer` (rascunho: editável; finalizada: leitura + "Imprimir formulário").
- [ ] **Step 2:** `review-drawer.tsx`: seções na ordem do papel; para cada critério um `radiogroup` 1–5 acessível (rótulo pt + zh pequeno) + observação; média ao vivo com `reviewAverage`; "Salvar rascunho" (POST/PATCH) e "Finalizar" (mostra a mensagem de `reviewFinalizeCheck` antes de chamar a API; em sucesso abre `/imprimir/avaliacao/$id` em nova aba e invalida `['performance']`).
- [ ] **Step 3:** Run `npm run typecheck -w apps/web` e `npm run test -w apps/web` → PASS.
- [ ] **Step 4: Commit** `feat(web): aba Avaliações no Painel`

### Task 8: Web — formulário para impressão

**Files:**
- Create: `apps/web/src/pages/print/performance-review.tsx`
- Modify: `apps/web/src/router.tsx` (rota `/imprimir/avaliacao/$id`, `beforeLoad` exige `performance.read`, igual à rota da linha ~85)

- [ ] **Step 1:** Página no padrão de `admission-documents.tsx` (`PRINT_CSS`, barra com Fechar/Baixar PDF, folhas A4). Duas folhas reproduzindo o PDF: cabeçalho azul-escuro "绩效评估表（试用期）Formulário de Avaliação de Desempenho"; Dados do Colaborador (do snapshot, CPF como veio da API); tabelas Competências Avaliadas e Técnicas com nota e observação; Pontos Fortes / Oportunidade de Melhorias / PDI; Ação de Desenvolvimento; Parecer com as 4 caixas (☒ na escolhida, ☐ nas outras) e Justificativa; Ciência do Colaborador (texto fixo bilíngue do PDF); 6 linhas de assinatura; rodapé "Page 1 of 2"/"Page 2 of 2". Rascunho mostra a marca d'água "RASCUNHO".
- [ ] **Step 2:** typecheck → PASS. Verificação visual na Task 11.
- [ ] **Step 3: Commit** `feat(web): formulário de avaliação para impressão`

### Task 9: Web — aba Desempenho

**Files:**
- Create: `apps/web/src/features/dashboard/performance-tab.tsx`

- [ ] **Step 1:** `useQuery(['performance','summary',filtros])`; filtro de período (mesmos `PERIODS` do Painel) e departamento; KPIs (`Kpi`): avaliações finalizadas, média geral, % reavaliar, % desligar; barras horizontais de média por critério (recharts `BarChart`, escala 1–5, rótulo pt); tabela por departamento; linha de evolução mensal; lista "Experiência vencendo" com marco, data e botão "Avaliar" (abre o `ReviewDrawer` com a pessoa e o período `admissão → dueDate`). Estado vazio com `EmptyState`.
- [ ] **Step 2:** typecheck → PASS.
- [ ] **Step 3: Commit** `feat(web): painel de desempenho`

### Task 10: Web — aba Desligamentos

**Files:**
- Create: `apps/web/src/features/dashboard/offboarding-tab.tsx`

- [ ] **Step 1:** Duas seções, "Programados" e "Desligados", cada linha com nome, departamento, data de desligamento, barra de progresso `done/7`; filtro Pendentes/Concluídos; linha abre `Drawer` com os 7 itens (checkbox + data + observação), salvando item a item via PUT da Task 5 com toast (`sonner`) e invalidação de `['offboarding']`. Link "Ver avaliação" quando `reviewId`.
- [ ] **Step 2:** typecheck → PASS.
- [ ] **Step 3: Commit** `feat(web): checklist de desligamento no Painel`

### Task 11: Textos, documentação, validação e ambiente de teste

**Files:**
- Modify: `apps/web/src/i18n/en.json`, `apps/web/src/i18n/zh.json`, `docs/ROADMAP.md` (módulos 11 Desempenho e 08 Offboarding: entregue parcial em 09/12/2026, pendências do spec), `README.md` se listar módulos

- [ ] **Step 1:** Traduções dos textos novos (en, zh).
- [ ] **Step 2:** `npm run validate` na raiz → typecheck, testes e build PASS. Cole a contagem de testes no relato.
- [ ] **Step 3:** Abrir o ambiente de teste (`npm run teste`), entrar como RH demo, percorrer: Painel → Avaliações (criar, finalizar, imprimir), Desempenho, Desligamentos (marcar item); repetir como gestor (vê só a equipe, CPF mascarado). Screenshot de cada aba e da impressão em 360 px e desktop.
- [ ] **Step 4: Commit** `docs: avaliação de desempenho e desligamentos`
