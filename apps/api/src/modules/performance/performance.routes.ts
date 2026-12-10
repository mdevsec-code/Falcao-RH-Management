import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod'
import { z } from 'zod'

import { REVIEW_STATUSES, reviewDraftInput, reviewUpdateInput, uuid } from '@falcao-rh/contracts'

import type { AppDeps } from '../../app'
import { ctxOf, requirePermission, tenantTx } from '../../http/context'
import { createReview, deleteReview, finalizeReview, getReview, listReviews, performanceSummary, updateReview } from './performance.service'

const idParams = z.object({ id: uuid })
const summaryQuery = z.object({ from: z.iso.date().optional(), to: z.iso.date().optional(), departmentId: uuid.optional() })
const listQuery = z.object({ employeeId: uuid.optional(), status: z.enum(REVIEW_STATUSES).optional() })

export const performanceRoutes =
  ({ db }: AppDeps): FastifyPluginAsyncZod =>
  async app => {
    const read = { preHandler: requirePermission('performance.read') }
    const manage = { preHandler: requirePermission('performance.manage') }

    app.get('/performance/reviews', { ...read, schema: { querystring: listQuery } }, async request => {
      const ctx = ctxOf(request)
      return tenantTx(db, ctx, tx => listReviews(tx, ctx, request.query))
    })
    app.get('/performance/summary', { ...read, schema: { querystring: summaryQuery } }, async request => {
      const ctx = ctxOf(request)
      return tenantTx(db, ctx, tx => performanceSummary(tx, ctx, request.query))
    })
    app.get('/performance/reviews/:id', { ...read, schema: { params: idParams } }, async request => {
      const ctx = ctxOf(request)
      return tenantTx(db, ctx, tx => getReview(tx, ctx, request.params.id))
    })
    app.post('/performance/reviews', { ...manage, schema: { body: reviewDraftInput } }, async (request, reply) => {
      const ctx = ctxOf(request)
      return reply.status(201).send(await tenantTx(db, ctx, tx => createReview(tx, ctx, request.body)))
    })
    app.patch('/performance/reviews/:id', { ...manage, schema: { params: idParams, body: reviewUpdateInput } }, async request => {
      const ctx = ctxOf(request)
      return tenantTx(db, ctx, tx => updateReview(tx, ctx, request.params.id, request.body))
    })
    app.post('/performance/reviews/:id/finalize', { ...manage, schema: { params: idParams } }, async request => {
      const ctx = ctxOf(request)
      return tenantTx(db, ctx, tx => finalizeReview(tx, ctx, request.params.id))
    })
    app.delete('/performance/reviews/:id', { ...manage, schema: { params: idParams } }, async (request, reply) => {
      const ctx = ctxOf(request)
      await tenantTx(db, ctx, tx => deleteReview(tx, ctx, request.params.id))
      return reply.status(204).send()
    })
  }
