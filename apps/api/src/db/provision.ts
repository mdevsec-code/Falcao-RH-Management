import { eq } from 'drizzle-orm'

import type { Role, TenantSettings } from '@falcao-rh/contracts'

import type { Auth } from '../auth/auth'
import { ensureDefaultCategories } from '../modules/documents/documents.service'
import { ensureDefaultStages } from '../modules/recruitment/stages.service'
import type { Database } from './client'
import { memberships, tenants } from './schema'

/**
 * Operações de sistema (seed, CLI de implantação, testes): rodam com o
 * usuário dono do banco, fora do RLS. Nunca são expostas por rota HTTP.
 */
export const createTenant = async (db: Database, input: { name: string; slug: string; cnpj?: string; settings?: TenantSettings }) => {
  const [tenant] = await db.insert(tenants).values(input).returning()
  await ensureDefaultCategories(db, tenant!.id)
  await ensureDefaultStages(db, tenant!.id)
  return tenant!
}

export const createUserWithPassword = async (
  auth: Auth,
  input: { name: string; email: string; password: string },
) => {
  const ctx = await auth.$context
  const existing = await ctx.internalAdapter.findUserByEmail(input.email)
  if (existing) return existing.user
  const user = await ctx.internalAdapter.createUser(
    { name: input.name, email: input.email.toLowerCase(), emailVerified: true },
    { method: 'admin' },
  )
  await ctx.internalAdapter.linkAccount({
    userId: user.id,
    providerId: 'credential',
    accountId: user.id,
    password: await ctx.password.hash(input.password),
  })
  return user
}

export const addMember = async (
  db: Database,
  input: { tenantId: string; userId: string; role: Role; employeeId?: string | null },
) => {
  const [row] = await db.insert(memberships).values(input).returning()
  return row!
}

/**
 * Primeira organização e seu administrador, na implantação (script
 * db/bootstrap). Recusa repetir: organização existente se administra pelo app.
 */
export const bootstrapOrganization = async (
  db: Database,
  auth: Auth,
  input: { orgName: string; slug: string; cnpj?: string; adminName: string; adminEmail: string; adminPassword: string },
) => {
  // O endereço vira /vagas/<slug>: só minúsculas, números e hífen.
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(input.slug)) throw new Error(`slug inválido: "${input.slug}". Use minúsculas, números e hífen (ex.: falcao).`)
  // A criação direta não passa pela política do Better Auth; exigimos mais que o mínimo dela (10).
  if (input.adminPassword.length < 12) throw new Error('A senha do administrador precisa de pelo menos 12 caracteres.')
  const [existing] = await db.select({ id: tenants.id }).from(tenants).where(eq(tenants.slug, input.slug))
  if (existing) throw new Error(`A organização "${input.slug}" já existe. Administre usuários pelo app (Acessos).`)

  // CPF e dados de saúde: administração e RH entram com MFA desde o primeiro dia (ajustável em Configurações).
  const settings: TenantSettings = { requireMfaFor: ['admin', 'hr'] }
  const tenant = await createTenant(db, { name: input.orgName, slug: input.slug, cnpj: input.cnpj, settings })
  const admin = await createUserWithPassword(auth, { name: input.adminName, email: input.adminEmail.toLowerCase(), password: input.adminPassword })
  await addMember(db, { tenantId: tenant.id, userId: admin.id, role: 'admin' })
  return { tenant, admin }
}
