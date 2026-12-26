import { z } from 'zod';
import { insertBillSchema, insertPaymentSchema, insertCategoryBudgetSchema, insertPayScheduleSchema, bills, payments, categoryBudgets, paySchedules } from './schema';

export const errorSchemas = {
  validation: z.object({
    message: z.string(),
    field: z.string().optional(),
  }),
  notFound: z.object({
    message: z.string(),
  }),
  internal: z.object({
    message: z.string(),
  }),
};

export const api = {
  bills: {
    list: {
      method: 'GET' as const,
      path: '/api/bills',
      responses: {
        200: z.array(z.custom<typeof bills.$inferSelect>()),
      },
    },
    create: {
      method: 'POST' as const,
      path: '/api/bills',
      input: insertBillSchema,
      responses: {
        201: z.custom<typeof bills.$inferSelect>(),
        400: errorSchemas.validation,
      },
    },
    update: {
      method: 'PUT' as const,
      path: '/api/bills/:id',
      input: insertBillSchema.partial(),
      responses: {
        200: z.custom<typeof bills.$inferSelect>(),
        404: errorSchemas.notFound,
      },
    },
    delete: {
      method: 'DELETE' as const,
      path: '/api/bills/:id',
      responses: {
        204: z.void(),
        404: errorSchemas.notFound,
      },
    },
    // Permanently delete an archived bill and all its payments.
    purge: {
      method: 'DELETE' as const,
      path: '/api/bills/:id/permanent',
      responses: {
        204: z.void(),
        404: errorSchemas.notFound,
        409: errorSchemas.validation,
      },
    },
    // Record the bill's last payment and end the bill (archived, endedAt set).
    finalPayment: {
      method: 'POST' as const,
      path: '/api/bills/:id/final-payment',
      input: z.object({
        paymentId: z.number().int().optional(),
        amount: z.string().min(1),
        paidDate: z.coerce.date(),
        dueDate: z.coerce.date(),
        confirmationNumber: z.string().optional(),
      }),
      responses: {
        200: z.object({
          paid: z.custom<typeof payments.$inferSelect>(),
          bill: z.custom<typeof bills.$inferSelect>(),
        }),
        400: errorSchemas.validation,
        404: errorSchemas.notFound,
      },
    },
    // Undo an ended bill: un-archive it and queue its next cycle.
    reopen: {
      method: 'POST' as const,
      path: '/api/bills/:id/reopen',
      responses: {
        200: z.custom<typeof bills.$inferSelect>(),
        404: errorSchemas.notFound,
      },
    },
  },
  payments: {
    list: {
      method: 'GET' as const,
      path: '/api/payments',
      responses: {
        200: z.array(z.custom<typeof payments.$inferSelect>()),
      },
    },
    create: {
      method: 'POST' as const,
      path: '/api/payments',
      input: insertPaymentSchema,
      responses: {
        201: z.custom<typeof payments.$inferSelect>(),
        400: errorSchemas.validation,
      },
    },
    // Pay a cycle that has no row yet. Safe to repeat: one payment per bill per month.
    record: {
      method: 'POST' as const,
      path: '/api/payments/record',
      input: z.object({
        billId: z.number().int(),
        amount: z.string().min(1),
        dueDate: z.coerce.date(),
        paidDate: z.coerce.date(),
        confirmationNumber: z.string().optional(),
        queueNext: z.boolean(),
      }),
      responses: {
        200: z.custom<typeof payments.$inferSelect>(),
        400: errorSchemas.validation,
        404: errorSchemas.notFound,
      },
    },
    update: {
      method: 'PUT' as const,
      path: '/api/payments/:id',
      input: insertPaymentSchema.partial(),
      responses: {
        200: z.custom<typeof payments.$inferSelect>(),
        404: errorSchemas.notFound,
      },
    },
    delete: {
      method: 'DELETE' as const,
      path: '/api/payments/:id',
      responses: {
        204: z.void(),
        404: errorSchemas.notFound,
      },
    },
  },
  budgets: {
    list: {
      method: 'GET' as const,
      path: '/api/budgets',
      responses: {
        200: z.array(z.custom<typeof categoryBudgets.$inferSelect>()),
      },
    },
    upsert: {
      method: 'POST' as const,
      path: '/api/budgets',
      input: insertCategoryBudgetSchema,
      responses: {
        201: z.custom<typeof categoryBudgets.$inferSelect>(),
        400: errorSchemas.validation,
      },
    },
    delete: {
      method: 'DELETE' as const,
      path: '/api/budgets/:id',
      responses: {
        204: z.void(),
        404: errorSchemas.notFound,
      },
    },
  },
  paySchedule: {
    get: {
      method: 'GET' as const,
      path: '/api/pay-schedule',
      responses: {
        200: z.custom<typeof paySchedules.$inferSelect>().nullable(),
      },
    },
    upsert: {
      method: 'PUT' as const,
      path: '/api/pay-schedule',
      input: insertPayScheduleSchema,
      responses: {
        200: z.custom<typeof paySchedules.$inferSelect>(),
        400: errorSchemas.validation,
      },
    },
  },
};

export function buildUrl(path: string, params?: Record<string, string | number>): string {
  let url = path;
  if (params) {
    Object.entries(params).forEach(([key, value]) => {
      if (url.includes(`:${key}`)) {
        url = url.replace(`:${key}`, String(value));
      }
    });
  }
  return url;
}
