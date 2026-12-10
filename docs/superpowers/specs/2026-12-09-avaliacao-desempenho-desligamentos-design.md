# Avaliação de desempenho, painel de desempenho e desligamentos

**Situação:** proposta, 09/12/2026. Abordagem A e aba Desligamentos no Painel escolhidas na conversa.

## Por quê

O RH da Falcão avalia cada colaborador no período de experiência num formulário bilíngue em papel (PT/中文, "绩效评估表（试用期）"), e acompanha os desligados (exame demissional, homologação e afins) fora do sistema. O pedido: preencher a avaliação no Falcão RH com notas de 1 a 5, gerar o formulário existente já preenchido, manter o histórico, ver os resultados num painel e controlar a saída de quem foi desligado. Tudo dentro do **Painel** (página inicial).

## Objetivos

1. Aba **Avaliações** no Painel: criar, salvar rascunho, finalizar e consultar o histórico de avaliações por pessoa.
2. Ao finalizar, gerar o **formulário existente** preenchido, pronto para imprimir ou salvar em PDF e colher as 6 assinaturas.
3. Aba **Desempenho** no Painel: indicadores das avaliações finalizadas.
4. Aba **Desligamentos** no Painel: desligados e desligamentos programados, com checklist de saída.

## Não objetivos

- Integração com o "portal da engenharia" (pendente: a Falcão ainda vai dizer o que é e quais dados vêm de lá). O painel usa só as avaliações feitas aqui.
- Integração com o Falcão Saúde Ocupacional: o RH marca o exame demissional à mão.
- Assinatura digital: as assinaturas continuam no papel impresso.
- Critérios editáveis por empresa, ciclos 180°/360°, metas.
- Rescisão, verbas e eSocial (seguem na folha, como hoje).

## Antiobjetivos

- Uma avaliação finalizada que muda depois: o histórico perde valor. Finalizada é somente leitura.
- Gestor vendo avaliação ou CPF de quem não é da equipe dele.
- Formulário gerado diferente do papel que o RH já usa.

## Abordagens consideradas

| | Como gera o formulário | Escolha |
|---|---|---|
| **A** | Página de impressão no app, réplica bilíngue preenchida, `window.print()` (mesmo padrão de `pages/print/admission-documents.tsx`) | **Escolhida**: sem dependência nova; o PDF é regenerável a qualquer momento a partir dos dados guardados |
| B | PDF gerado no servidor e guardado em Documentos | Biblioteca nova e código a mais para repetir o que o histórico já guarda |
| C | Escrever por cima do PDF original | O PDF não tem campos; depende de coordenadas, frágil |

## O formulário (fonte: "Formulário de Avaliação de Desempenho.pdf", 2 páginas)

**Dados do colaborador:** nome completo, departamento, cargo, matrícula, CPF, data de admissão, período de avaliação (de/até), avaliador, data da avaliação.

**Competências avaliadas** (nota 1–5 + observação), nesta ordem:
`quality` Qualidade do Trabalho 工作质量 · `productivity` Produtividade 生产率 · `punctuality` Pontualidade 准时性 · `attendance` Assiduidade 出勤率 · `organization` Organização 组织 · `commitment` Comprometimento 承诺 · `teamwork` Trabalho em Equipe 团队合作 · `communication` Comunicação 沟通 · `initiative` Iniciativa 倡议 · `safety` Cumprimento das normas de segurança 符合安全标准

**Competências técnicas** (nota 1–5 + observação):
`technical_knowledge` Conhecimento Técnico 技术知识 · `execution_quality` Qualidade da execução 执行质量 · `tool_use` Uso correto de ferramentas 正确使用工具 · `procedures` Cumprimento dos procedimentos 遵守程序 · `equipment_care` Conservação de equipamentos 设备维护

**Feedback e PDI:** pontos fortes, oportunidades de melhoria, PDI, ação de desenvolvimento.

**Parecer do gestor** (uma opção) + justificativa: `keep` Permanecer na função (保持原职) · `training` Necessita treinamento (需要接受培训) · `reassess_90` Reavaliar em 90 dias (90天内进行评估) · `terminate` Programar desligamento (办理员工离职手续).

**Ciência do colaborador** (texto fixo bilíngue) e **assinaturas**: Colaborador(a), Gestor Imediato, Responsável de RH, Gestor Superior, Gerente RH (中方人力负责人), Líder Projeto Chinês (中方项目负责人). Linhas em branco no impresso.

## Desenho

### Contratos (`packages/contracts/src/performance.ts`)
- `PERFORMANCE_CRITERIA`: os 15 critérios acima, `{ key, group: 'core' | 'technical', pt, zh }`.
- `REVIEW_DECISIONS` com rótulos pt/zh; `OFFBOARDING_ITEMS` (abaixo).
- Esquemas zod de entrada: rascunho aceita notas parciais; finalizar exige as 15 notas (inteiros 1–5), período (até ≥ de), avaliador e parecer; justificativa obrigatória quando o parecer não é `keep`.
- Permissões novas: `performance.read`, `performance.manage`. Admin e RH: ambas, escopo `all`. Gestor: ambas, escopo `team` (avalia a própria equipe). Colaborador: nenhuma.
- Desligamentos reusam `employees.terminate` (já é de admin e RH). Sem permissão nova.

### Banco (migrações `0019_performance_offboarding.sql` gerada + `0020_performance_offboarding_security.sql` manual)
- `performance_reviews`: `tenant_id`, `employee_id`, `evaluator_user_id`, `evaluator_name`, `period_start`, `period_end`, `review_date`, `status` (`draft` | `finalized`), `scores` jsonb `{ [criterio]: { score: 1..5 | null, note: string } }`, `strengths`, `improvements`, `pdi`, `development_action`, `decision` (nullable até finalizar), `justification`, `employee_snapshot` jsonb (nome, departamento, cargo, matrícula, CPF, admissão, gravado ao finalizar para o histórico não mudar quando a ficha muda), `finalized_at`, `finalized_by`, timestamps.
- `offboarding_items`: `tenant_id`, `employee_id`, `item`, `done_at` (data), `done_by`, `note`, timestamps; único por (tenant, employee, item).
- Segurança como em `0018_benefits_security.sql`: RLS `tenant_isolation`, `GRANT` mínimo, FKs compostas por tenant, `CHECK (period_end >= period_start)`. Finalizada imutável: o serviço recusa edição, e um trigger impede `UPDATE`/`DELETE` em linha com `status = 'finalized'` (mesma ideia da auditoria imutável).
- Toda criação, finalização e marcação de checklist grava em `audit_logs`.

### API (`apps/api/src/modules/performance`, `.../offboarding`)
- `GET /performance/reviews?employeeId=&status=&from=&to=`: lista no escopo do usuário.
- `POST /performance/reviews`: cria rascunho; preenche avaliador com o usuário atual e o período padrão (admissão → hoje).
- `PATCH /performance/reviews/:id`: edita rascunho. `POST /performance/reviews/:id/finalize`: valida, grava snapshot, trava.
- `DELETE /performance/reviews/:id`: só rascunho.
- `GET /performance/summary?from=&to=&departmentId=`: média geral, média por critério, por departamento, contagem por parecer, evolução mensal, e a lista **experiência vencendo** (pessoas ativas com 45 ou 90 dias de casa nos próximos 15 dias, ou já passados, sem avaliação finalizada nesse marco).
- `GET /offboarding?status=pending|done`: desligados (`status = terminated`) com progresso do checklist + **programados** (última avaliação finalizada com parecer `terminate` e pessoa ainda ativa).
- `PUT /offboarding/:employeeId/items/:item`: marca/desmarca com data e observação.
- CPF no snapshot e na listagem é mascarado para quem não tem `employees.read_sensitive` (gestor).

### Checklist de saída (`OFFBOARDING_ITEMS`)
1. Exame demissional (ASO) realizado
2. Aviso prévio / comunicação formal entregue
3. Rescisão (TRCT) assinada / homologação — rótulo "Homologação / assinatura da rescisão", porque desde a Reforma de 2017 a homologação no sindicato só é exigida quando a convenção coletiva pede
4. Devolução de EPI, uniforme e crachá
5. Baixa de acessos (sistemas, obra, transporte)
6. Guias entregues (FGTS, seguro-desemprego)
7. Benefícios encerrados (VA/VR, transporte)

### Interface
- `pages/dashboard.tsx` ganha `Segmented` no topo: **Visão geral** (atual, intacta) · **Avaliações** · **Desempenho** · **Desligamentos**. Cada aba aparece só com a permissão; a aba fica na URL (`?aba=avaliacoes`) para voltar no mesmo lugar.
- **Avaliações:** tabela (data-table) com pessoa, período, avaliador, média, parecer, situação; filtro por pessoa e situação; "Nova avaliação" abre um drawer com o formulário em seções iguais ao papel; nota por botões 1–5 (radio acessível), observação por critério, média calculada ao vivo; "Salvar rascunho" e "Finalizar"; ao finalizar, abre a página de impressão. Na linha de uma finalizada: "Ver / imprimir". Histórico por pessoa: filtro por pessoa mostra todas em ordem, com a média de cada uma.
- **Impressão:** rota `/imprimir/avaliacao/$id` em `pages/print/performance-review.tsx`, réplica do layout do PDF (cabeçalho azul-escuro, tabelas, caixas do parecer marcadas, 2 páginas A4 com `@media print`), bilíngue como o original, dados do snapshot.
- **Desempenho:** KPIs (avaliações finalizadas, média geral, % reavaliar/desligar), barras de média por critério (recharts, já instalado), média por departamento, evolução mensal, lista "experiência vencendo" com botão "Avaliar".
- **Desligamentos:** duas listas, Programados e Desligados; cada pessoa abre um drawer com o checklist (data + observação por item) e barra de progresso; filtro pendentes/concluídos.
- Textos novos em pt (padrão) com `en.json` e `zh.json`.

### Dados de demonstração
`demo-data.ts` ganha avaliações (finalizadas e rascunho, notas variadas, um parecer "Programar desligamento") e desligados com checklist parcial, para o ambiente de teste mostrar tudo.

### Testes
- API: criar/editar/finalizar; finalizada não muda (serviço e trigger); validação 1–5 e justificativa; gestor só vê e avalia a equipe; CPF mascarado para gestor; isolamento entre empresas nas duas tabelas novas (estende `tenant-isolation.test.ts`); resumo calcula médias; checklist marca/desmarca e aparece "programado" após parecer `terminate`.
- Contratos: 15 critérios, regras do zod.
- Web: cálculo da média e do marco de experiência (funções puras).

## Decisões deixadas ao construtor
- Nomes exatos de componentes e queries, desde que sigam os padrões de `benefits`/`transport`.
- Layout fino da impressão, desde que reproduza as seções e a ordem do PDF.

## Pendências com a Falcão
- O que é o "portal da engenharia" e quais dados o painel deve puxar de lá.
- Confirmar os itens do checklist de saída.
- Se a avaliação deve existir também fora da experiência (avaliação periódica).
