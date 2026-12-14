# Implantação, infraestrutura e custos

## Recomendação

Tudo na **AWS, região São Paulo (sa-east-1)**: menor latência para os usuários (canteiros e sede no Brasil), dados pessoais armazenados no país, rede privada entre aplicação e banco, e um caminho de crescimento sem migração de provedor. Justificativa e alternativas em [TECHNOLOGY_DECISIONS.md](TECHNOLOGY_DECISIONS.md#hospedagem) e ADR-0010.

### MVP (Falcão, até ~500 colaboradores)

```mermaid
flowchart LR
  U[Usuários] -->|HTTPS| R53[Route 53 / DNS]
  R53 --> EC2
  subgraph VPC["VPC sa-east-1"]
    subgraph pub["Sub-rede pública"]
      EC2["EC2 t4g.medium<br/>Caddy: TLS + estáticos<br/>API (Node) + worker + ClamAV"]
    end
    subgraph priv["Sub-rede privada"]
      RDS[("RDS PostgreSQL 17<br/>db.t4g.micro, criptografado<br/>PITR 7 dias")]
    end
  end
  EC2 --> RDS
  EC2 --> S3[(S3 privado<br/>documentos)]
  EC2 --> SES[SES<br/>e-mail]
  EC2 --> CW[CloudWatch<br/>logs e alarmes]
```

- Uma instância roda proxy, API e worker de automações (`node apps/api/dist/worker.js`), processos separados gerenciados por systemd ou Docker Compose.
- Documentos no S3 (`STORAGE_DRIVER=s3`), bucket privado com bloqueio de acesso público e criptografia padrão; a instância acessa por perfil IAM, sem chave fixa.
- Banco sem IP público; só a instância acessa (security group).
- Segredos no AWS Systems Manager Parameter Store (SecureString), lidos no início do processo. Nada de `.env` com segredo de produção em disco versionado.

### Crescimento (vários tenants, milhares de colaboradores)

- **Aplicação:** ECS Fargate, 2+ tarefas da API e 1+ do worker atrás de um Application Load Balancer, em duas zonas.
- **Banco:** RDS db.t4g.medium (ou maior) **Multi-AZ**, PITR de 35 dias, réplica de leitura para relatórios pesados.
- **Borda:** CloudFront servindo a interface e protegendo a API (AWS WAF com regras gerenciadas).
- **Cache e rate limit compartilhado:** ElastiCache (Valkey/Redis) quando houver mais de uma instância da API.

## Estimativa de custos mensais

Valores **aproximados em US$**, baseados em preços públicos de outubro de 2026 levantados por agregadores de terceiros ([Sparecores](https://sparecores.com/database/aws/db.t4g.micro), [Bytebase](https://www.bytebase.com/dbcost/rds/instance/db.t4g.micro/)). sa-east-1 costuma custar 30 a 60% mais que us-east-1. **Valide na [AWS Pricing Calculator](https://calculator.aws/) antes de contratar.**

| Item | MVP | Crescimento |
| --- | --- | --- |
| Computação | EC2 t4g.medium + 30 GB: ~US$ 40 | Fargate 2×API + 1×worker (0,5 vCPU / 1 GB): ~US$ 60 |
| Balanceador | não usa | ALB: ~US$ 25 |
| Banco | RDS db.t4g.micro Single-AZ + 20 GB gp3: ~US$ 30 | db.t4g.medium Multi-AZ + 100 GB: ~US$ 160 |
| Backups extras | ~US$ 2 | ~US$ 10 |
| Arquivos (S3) | ~US$ 1 | ~US$ 5 |
| E-mail (SES) | < US$ 1 | ~US$ 3 |
| DNS, CloudWatch, Parameter Store | ~US$ 5 | ~US$ 20 |
| CDN + WAF | não usa | ~US$ 20 |
| Cache | não usa | ElastiCache t4g.micro: ~US$ 15 |
| Monitoramento de erros (Sentry) | plano gratuito ou Team | ~US$ 26 |
| **Total aproximado** | **~US$ 60/mês** | **~US$ 340/mês** |

Comparação honesta: uma VPS (como a da Falcão) com o banco na mesma máquina sairia por ~US$ 10-15/mês, mas sem PITR, sem criptografia gerenciada, sem failover e com o banco de dados pessoais a cargo da equipe. A diferença (~US$ 45/mês) é o preço de não autogerir o banco, e é a recomendação para dados de RH.

## Passo a passo do primeiro deploy

1. **Conta e rede:** conta AWS dedicada (ou organização com conta de produção separada), MFA no root, VPC com sub-redes pública e privada em duas zonas.
2. **Banco:** RDS PostgreSQL 17, criptografia KMS, sub-rede privada, retenção de backup 7 dias, `rds.force_ssl=1`. Crie o banco `falcao_rh` e um usuário dono (`falcao_rh`) com senha forte guardada no Parameter Store.
3. **Instância:** EC2 **t4g.medium** (4 GB; o antivírus sozinho usa ~1,5 GB), Ubuntu LTS ARM ou Amazon Linux 2023, Node 24, **Caddy** (TLS automático). Acesso por SSM Session Manager, sem porta 22 aberta; o security group só abre 80 e 443.
4. **Variáveis:** `NODE_ENV=production`, `AUTH_SECRET` (48 bytes aleatórios: `openssl rand -base64 48`), `WEB_ORIGIN` e `API_URL` com o domínio público, `HOST=127.0.0.1` (só o proxy expõe a API), `TURNSTILE_SECRET` (captcha do formulário de candidatura; sem ele valem só a armadilha e o tempo mínimo) e `PUBLIC_EMBED_ORIGINS` se o site da empresa embutir a página de vagas.
   - **Banco com certificado verificado:** `DATABASE_URL=postgres://falcao_rh:SENHA@<endpoint>:5432/falcao_rh?sslmode=verify-full`. O Node não conhece a autoridade do RDS: baixe `https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem` para `/etc/falcao/rds-ca.pem` e defina `NODE_EXTRA_CA_CERTS=/etc/falcao/rds-ca.pem` no serviço. Sem isso a conexão falha (o driver `pg` trata `require` como `verify-full`).
   - O `.env` fica fora do repositório, com permissão `600` e dono `falcao`; segredos vêm do Parameter Store.
5. **Antivírus:** todo upload (currículo, documento, admissão) passa pelo ClamAV e é **recusado se ele estiver fora do ar**. `sudo apt install clamav-daemon clamav-freshclam`, em `/etc/clamav/clamd.conf` defina `TCPSocket 3310`, `TCPAddr 127.0.0.1` e `StreamMaxLength 25M`, depois `systemctl enable --now clamav-freshclam clamav-daemon`. A primeira atualização das assinaturas leva alguns minutos.
6. **Build e migração:**
   ```bash
   npm ci
   npm run build
   node --env-file=.env apps/api/dist/db/migrate.js
   ```
7. **Processos:** `node apps/api/dist/server.js` como serviço systemd com reinício automático; o proxy serve `apps/web/dist` e encaminha `/api` para `127.0.0.1:3333`, com SPA fallback para `index.html`.
8. **Primeira organização e administrador:** uma vez, pelo script de implantação (nunca pelo seed de demonstração, bloqueado em produção). A senha vem do ambiente, não da linha de comando; a organização nasce exigindo MFA de administração e RH.
   ```bash
   read -rs BOOTSTRAP_ADMIN_PASSWORD && export BOOTSTRAP_ADMIN_PASSWORD   # 12+ caracteres
   BOOTSTRAP_ORG_NAME="Falcão Soluções e Engenharia" BOOTSTRAP_ORG_SLUG=falcao \
   BOOTSTRAP_ADMIN_NAME="Nome do responsável" BOOTSTRAP_ADMIN_EMAIL=rh@rhfalcao.com.br \
   node --env-file=.env apps/api/dist/db/bootstrap.js
   unset BOOTSTRAP_ADMIN_PASSWORD
   ```
9. **E-mail:** verificar o domínio no SES, sair do sandbox, criar credenciais SMTP e definir `SMTP_URL` e `MAIL_FROM`. A API recusa iniciar em produção sem `SMTP_URL`.
10. **Arquivos:** bucket S3 privado em sa-east-1, `STORAGE_DRIVER=s3` e `S3_BUCKET`; perfil IAM da instância com `s3:PutObject`, `s3:GetObject` e `s3:DeleteObject` só nesse bucket (sem o último, a exclusão de dados de candidatos pela LGPD falha). Bloqueio de acesso público ligado e criptografia SSE-S3.
11. **Automações:** serviço systemd para `node apps/api/dist/worker.js` (roda a cada hora; pode ter mais de uma instância sem avisos duplicados).
12. **Observabilidade:** logs para o CloudWatch, alarmes de CPU, conexões e armazenamento do RDS, health check em `/health`.

### Domínio .br

O Route 53 não registra `.com.br`: o registro é feito no [Registro.br](https://registro.br) (exige CNPJ para `.com.br`), e o DNS é delegado à AWS.

1. Crie uma *hosted zone* pública no Route 53 com o domínio (`rhfalcao.com.br`) e anote os 4 servidores de nome (NS).
2. No Registro.br, em "Alterar servidores DNS", troque pelos NS da AWS. A propagação leva de minutos a algumas horas.
3. No Route 53: registros `A` de `rhfalcao.com.br` (raiz) e `www.rhfalcao.com.br` para o IP elástico da EC2. O Caddy emite o certificado TLS sozinho quando o DNS já aponta para a instância.
4. E-mail pelo SES no mesmo domínio: registros DKIM (3 CNAME, criados pelo próprio SES), SPF (`TXT "v=spf1 include:amazonses.com ~all"`) e DMARC (`_dmarc TXT "v=DMARC1; p=quarantine; rua=mailto:..."`). Sem eles, convites e avisos caem no spam.
5. Atualize `WEB_ORIGIN` e `API_URL` (`https://rhfalcao.com.br`) e `MAIL_FROM` (ex.: `Falcão RH <nao-responda@rhfalcao.com.br>`) antes de subir a API: CORS, cookies de sessão e links dos e-mails dependem deles.

Proxy (Caddy). Use o Caddy: ele **substitui** o `X-Forwarded-For` que vem do cliente, e é desse cabeçalho que saem os IPs dos limites de tentativa de login. Com Nginx, seria preciso `proxy_set_header X-Forwarded-For $remote_addr;` (o padrão `$proxy_add_x_forwarded_for` deixa o cliente forjar o IP).

```
rhfalcao.com.br {
  encode zstd gzip
  handle /api/* {
    reverse_proxy 127.0.0.1:3333
  }
  handle {
    root * /srv/falcao-rh/apps/web/dist
    try_files {path} /index.html
    file_server
  }
  header {
    Strict-Transport-Security "max-age=31536000; includeSubDomains"
    X-Content-Type-Options nosniff
    Referrer-Policy strict-origin-when-cross-origin
    Permissions-Policy "camera=(), microphone=(), geolocation=()"
  }
  # Clickjacking: só a página de vagas vai num iframe, e só nos sites de PUBLIC_EMBED_ORIGINS (troque pelo site da empresa).
  @embeddable path /vagas /vagas/*
  header @embeddable Content-Security-Policy "frame-ancestors 'self' https://www.falcao.com.br"
  @app not path /vagas /vagas/* /api/*
  header @app Content-Security-Policy "frame-ancestors 'none'"
}

www.rhfalcao.com.br {
  redir https://rhfalcao.com.br{uri} permanent
}
```

## Junto com o Falcão Saúde Ocupacional

Os dois sistemas dividem o domínio, a instância EC2 e a instância RDS, mas **cada um tem o seu banco e o seu usuário**. Uma instância RDS só, portanto uma conta só. Nada de tabelas no mesmo banco: o `prisma migrate` da Saúde trata tabelas desconhecidas como divergência e oferece zerar o banco, e dados de saúde (ASO, CID) são sensíveis na LGPD, então ficam isolados.

```
rhfalcao.com.br (Registro.br → Route 53)
├── rhfalcao.com.br        → EC2 → Caddy → web estático + API RH  (127.0.0.1:3333)
└── saude.rhfalcao.com.br  → EC2 → Caddy → web estático + API Saúde (127.0.0.1:3000)

RDS PostgreSQL (1 instância)
├── falcao_rh     dono: falcao_rh     (Drizzle; cria tabelas com RLS para falcao_app)
└── falcao_saude  dono: falcao_saude  (Prisma)
```

**1. Bancos e usuários.** Rode uma vez no RDS, conectado com o usuário mestre (via SSM/bastion; o RDS não tem acesso público). Troque as senhas por valores aleatórios e guarde-as no Parameter Store.

```sql
CREATE ROLE falcao_rh    LOGIN PASSWORD 'TROQUE';
CREATE ROLE falcao_saude LOGIN PASSWORD 'TROQUE';
-- As migrações 0001 e 0005 do RH usam as roles falcao_app e falcao_public (NOLOGIN).
-- Criadas aqui, o usuário falcao_rh não precisa de CREATEROLE. Roles valem para a instância inteira.
CREATE ROLE falcao_app    NOLOGIN;
CREATE ROLE falcao_public NOLOGIN;
GRANT falcao_app, falcao_public TO falcao_rh WITH ADMIN OPTION;

-- No RDS o mestre não é superusuário: precisa ser membro para criar o banco em nome do dono.
GRANT falcao_rh, falcao_saude TO CURRENT_USER;
CREATE DATABASE falcao_rh    OWNER falcao_rh;
CREATE DATABASE falcao_saude OWNER falcao_saude;

-- Um sistema não conecta no banco do outro.
REVOKE CONNECT ON DATABASE falcao_rh    FROM PUBLIC;
REVOKE CONNECT ON DATABASE falcao_saude FROM PUBLIC;
GRANT  CONNECT ON DATABASE falcao_rh    TO falcao_rh;
GRANT  CONNECT ON DATABASE falcao_saude TO falcao_saude;
```

**2. DNS (Route 53).** Mais um registro `A` para o IP elástico da EC2: `saude.rhfalcao.com.br`. O Caddy emite os dois certificados.

**3. Caddy.** Acrescente o segundo site ao Caddyfile acima (mesmos cabeçalhos):

```
saude.rhfalcao.com.br {
  encode zstd gzip
  handle /api/* {
    reverse_proxy 127.0.0.1:3000
  }
  handle {
    root * /srv/falcao-saude/dist
    try_files {path} /index.html
    file_server
  }
}
```

**4. Variáveis.**

| Sistema | Variável | Valor |
| --- | --- | --- |
| RH (API) | `DATABASE_URL` | `postgres://falcao_rh:SENHA@<endpoint-rds>:5432/falcao_rh?sslmode=require` |
| RH (API) | `WEB_ORIGIN`, `API_URL` | `https://rhfalcao.com.br` |
| Saúde (API, `server/.env`) | `DATABASE_URL` | `postgresql://falcao_saude:SENHA@<endpoint-rds>:5432/falcao_saude?schema=public&sslmode=require` |
| Saúde (API) | `CORS_ORIGIN`, `FRONTEND_URL` | `https://saude.rhfalcao.com.br` |
| Saúde (API) | `PORT` | `3000` (a API escuta em todas as interfaces: o security group só abre 80 e 443) |
| Saúde (build do site) | `VITE_API_URL` | `https://saude.rhfalcao.com.br/api` (precisa ser URL completa) |
| Saúde (build do site) | `VITE_ENABLE_MSW` | `false` |

Migrações: RH com `npm run db:migrate`; Saúde com `npx prisma migrate deploy` (nunca `migrate dev` em produção).

**Capacidade.** A EC2 t4g.medium (4 GB) roda as duas APIs, o worker do RH e o ClamAV (~1,5 GB) no MVP; se a memória passar de 80% no CloudWatch, suba para t4g.large. O RDS db.t4g.micro aceita até ~80 conexões: mantenha o pool de cada API em 10 ou menos.

**O que continua separado.** Login (Better Auth no RH; JWT e Microsoft na Saúde) e cadastro de pessoas. Para a Saúde não duplicar colaboradores, ela deve buscá-los pela API do RH, nunca lendo o banco `falcao_rh`.

## CI/CD

O GitHub Actions (`.github/workflows/ci.yml`) roda a cada push: tipos, testes, build e a suíte ponta a ponta contra um PostgreSQL 17 real com os dados de demonstração. Próximo passo: na `main`, deploy por SSM: copia o build, roda migrações, reinicia o serviço, verifica `/health`. Migrações rodam antes da troca de versão e devem ser compatíveis com a versão anterior (expandir, migrar, contrair).

## Backup e recuperação de desastres

| Cenário | Como recuperar | Objetivo |
| --- | --- | --- |
| Erro humano (dados apagados) | PITR do RDS para um banco novo, extrair as linhas, reinserir | RPO 5 min, RTO 2 h |
| Instância da aplicação perdida | Nova instância a partir do script de provisionamento + último build | RTO 1 h |
| Falha da zona | MVP: restaurar snapshot em outra zona. Crescimento: Multi-AZ automático | MVP RTO 4 h; crescimento < 2 min |
| Conta comprometida ou exclusão em massa | `pg_dump` diário criptografado em outra conta AWS | RPO 24 h |

Teste de restauração mensal, registrado. Os segredos de recuperação ficam com duas pessoas nomeadas pela Falcão.
