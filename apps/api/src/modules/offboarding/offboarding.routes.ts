import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod'
import { z } from 'zod'

import { OFFBOARDING_ITEM_KEYS, offboardingItemInput, uuid } from '@falcao-rh/contracts'

import type { AppDeps } from '../../app'
import { ctxOf, requirePermission, tenantTx } from '../../http/context'
import { listOffboarding, setOffboardingItem } from './offboarding.service'

const itemParams = z.object({ employeeId: uuid, item: z.enum(OFFBOARDING_ITEM_KEYS) })

export const offboardingRoutes =
  ({ db }: AppDeps): FastifyPluginAsyncZod =>
  async app => {
    const terminate = { preHandler: requirePermission('employees.terminate') }

    app.get('/offboarding', terminate, async request => tenantTx(db, ctxOf(request), listOffboarding))
    app.put('/offboarding/:employeeId/items/:item', { ...terminate, schema: { params: itemParams, body: offboardingItemInput } }, async request => {
      const ctx = ctxOf(request)
      return tenantTx(db, ctx, tx => setOffboardingItem(tx, ctx, request.params.employeeId, request.params.item, request.body))
    })
  }
