import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { bootstrapOrganization } from '../src/db/provision'
import { createTestApp, type TestApp } from './harness'

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

const input = {
  orgName: 'Falcão Soluções e Engenharia',
  slug: 'falcao',
  adminName: 'Administração RH',
  adminEmail: 'Admin@Producao.invalid',
  adminPassword: 'uma-senha-bem-forte-1',
}

describe('primeira organização em produção', () => {
  it('cria a organização e o administrador, que entra e vê a organização', async () => {
    const result = await bootstrapOrganization(t.db, t.auth, input)
    expect(result.tenant.slug).toBe('falcao')

    const cookie = await t.login('admin@producao.invalid', input.adminPassword)
    const me = (await t.app.inject({ method: 'GET', url: '/api/v1/me', headers: { cookie } })).json()
    expect(me.tenant.name).toBe('Falcão Soluções e Engenharia')
    expect(me.role).toBe('admin')
    // Produção nasce exigindo MFA de administração e RH: o primeiro acesso cai no cadastro do autenticador.
    expect(me.mfaPending).toBe(true)
  })

  it('não cria de novo uma organização que já existe', async () => {
    await expect(bootstrapOrganization(t.db, t.auth, input)).rejects.toThrow('já existe')
  })

  it('recusa senha curta e endereço de vagas inválido', async () => {
    await expect(bootstrapOrganization(t.db, t.auth, { ...input, slug: 'outra', adminPassword: 'curta-123' })).rejects.toThrow('12 caracteres')
    await expect(bootstrapOrganization(t.db, t.auth, { ...input, slug: 'Com Espaço' })).rejects.toThrow('slug')
  })
})
