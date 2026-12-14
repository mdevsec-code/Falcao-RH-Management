/**
 * Implantação: cria a primeira organização e o administrador. Roda uma vez,
 * no servidor, depois das migrações. A senha vem do ambiente, nunca da linha
 * de comando (fica no histórico):
 *
 *   read -rs BOOTSTRAP_ADMIN_PASSWORD && export BOOTSTRAP_ADMIN_PASSWORD
 *   BOOTSTRAP_ORG_NAME="Falcão Soluções e Engenharia" BOOTSTRAP_ORG_SLUG=falcao \
 *   BOOTSTRAP_ADMIN_NAME="Nome" BOOTSTRAP_ADMIN_EMAIL=rh@empresa.com.br \
 *   node --env-file=.env apps/api/dist/db/bootstrap.js
 */
import { createAuth } from '../auth/auth'
import { loadEnv } from '../env'
import { MemoryMailer } from '../lib/mailer'
import { createDb } from './client'
import { bootstrapOrganization } from './provision'

const need = (name: string) => {
  const value = process.env[name]?.trim()
  if (!value) throw new Error(`Defina ${name}.`)
  return value
}

const env = loadEnv()
const input = {
  orgName: need('BOOTSTRAP_ORG_NAME'),
  slug: need('BOOTSTRAP_ORG_SLUG'),
  cnpj: process.env.BOOTSTRAP_ORG_CNPJ?.trim() || undefined,
  adminName: need('BOOTSTRAP_ADMIN_NAME'),
  adminEmail: need('BOOTSTRAP_ADMIN_EMAIL'),
  adminPassword: need('BOOTSTRAP_ADMIN_PASSWORD'),
}

const { db, close } = createDb(env.DATABASE_URL)
try {
  const { tenant, admin } = await bootstrapOrganization(db, createAuth({ db, env, mailer: new MemoryMailer() }), input)
  console.log(`Organização "${tenant.name}" criada. Administrador: ${admin.email}. Entre em ${env.WEB_ORIGIN}.`)
  console.log('Se esse e-mail já tinha conta, a senha antiga continua valendo.')
} finally {
  await close()
}
