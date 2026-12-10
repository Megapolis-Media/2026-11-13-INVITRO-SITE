import { z } from 'zod';
import { recoveryCodePattern, supportTopics } from './fields';

export const ticket = z.object({
  id: z.number().int().positive().safe(),
  ticketId: z.string().max(80),
  subject: z.string().max(300),
  status: z.enum(['NEW', 'IN_PROGRESS', 'CLOSED']),
});

export const message = z.object({
  id: z.number().int().positive().safe(),
  thread: z.literal('client'),
  authorType: z.string().max(40),
  authorName: z.string().max(120),
  body: z.string().max(12_000),
  createdAt: z.string().datetime(),
});

export const ticketPage = z.object({
  tickets: z.array(ticket).max(20),
  hasMore: z.boolean(),
  nextCursor: z.number().int().positive().safe().nullable(),
});

export const messagePage = z.object({
  ticket,
  messages: z.array(message).max(50),
  hasMore: z.boolean(),
  nextCursor: z.number().int().nonnegative().safe(),
});

export const newTicket = z.object({
  subject: z.enum(supportTopics),
  body: z.string().trim().min(1).max(4000),
  clientRequestId: z.string().uuid(),
}).strict();

export const recoveryCode = z.string().trim().toUpperCase().regex(new RegExp(`^${recoveryCodePattern}$`));
export const recoveryDetails = z.object({ recoveryCode, expiresAt: z.string().datetime() });

export const newMessage = z.object({
  body: newTicket.shape.body,
  clientMessageId: z.string().uuid(),
}).strict();

export type SupportTicket = z.infer<typeof ticket>;
export type SupportMessage = z.infer<typeof message>;
export type TicketPage = z.infer<typeof ticketPage>;
export type MessagePage = z.infer<typeof messagePage>;
export type RecoveryDetails = z.infer<typeof recoveryDetails>;
