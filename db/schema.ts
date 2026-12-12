import {sqliteTable,text,integer,uniqueIndex,index} from 'drizzle-orm/sqlite-core';
export const participants=sqliteTable('participants',{id:text('id').primaryKey(),email:text('email').notNull().unique(),first:text('first').notNull().default(''),last:text('last').notNull().default(''),agglomeration:text('agglomeration').notNull().default(''),position:text('position').notNull().default(''),seconds:integer('seconds').notNull().default(0),heartbeat:integer('heartbeat').notNull().default(0),created:integer('created').notNull()});
export const codes=sqliteTable('codes',{email:text('email').primaryKey(),hash:text('hash').notNull(),expires:integer('expires').notNull(),created:integer('created').notNull(),attempts:integer('attempts').notNull().default(0),ip:text('ip').notNull()},t=>[index('codes_ip_created').on(t.ip,t.created)]);
export const sessions=sqliteTable('sessions',{hash:text('hash').primaryKey(),user:text('user').notNull(),expires:integer('expires').notNull()});
export const tickets=sqliteTable('tickets',{id:integer('id').primaryKey({autoIncrement:true}),user:text('user').notNull(),kind:text('kind').notNull(),created:integer('created').notNull()},t=>[uniqueIndex('tickets_user_kind').on(t.user,t.kind),index('tickets_kind').on(t.kind)]);
export const achievements=sqliteTable('achievements',{id:text('id').primaryKey(),user:text('user').notNull(),game:text('game').notNull(),points:integer('points').notNull(),created:integer('created').notNull()},t=>[uniqueIndex('achievements_user_game').on(t.user,t.game)]);
export const challenges=sqliteTable('challenges',{id:text('id').primaryKey(),user:text('user').notNull(),game:text('game').notNull(),created:integer('created').notNull(),attempts:integer('attempts').notNull().default(0)},t=>[uniqueIndex('challenges_user_game').on(t.user,t.game)]);
export const media=sqliteTable('media',{id:text('id').primaryKey(),user:text('user').notNull(),key:text('key').notNull(),name:text('name').notNull(),type:text('type').notNull(),kind:text('kind').notNull(),size:integer('size').notNull(),consent:integer('consent').notNull(),created:integer('created').notNull()},t=>[index('media_user').on(t.user)]);
export const messages=sqliteTable('messages',{id:text('id').primaryKey(),user:text('user').notNull(),kind:text('kind').notNull(),recipient:text('recipient').notNull(),body:text('body').notNull(),mediaId:text('media_id'),created:integer('created').notNull()},t=>[index('messages_user').on(t.user)]);
export const broadcastPosts=sqliteTable('broadcast_posts',{id:text('id').primaryKey(),user:text('user'),kind:text('kind').notNull(),senderName:text('sender_name').notNull(),position:text('position').notNull(),agglomeration:text('agglomeration').notNull().default(''),recipient:text('recipient').notNull(),recipientEmail:text('recipient_email').notNull(),body:text('body').notNull(),template:text('template').notNull(),track:text('track').notNull(),ip:text('ip').notNull(),state:text('state').notNull(),delivery:text('delivery').notNull(),mediaId:text('media_id'),created:integer('created').notNull(),attempted:integer('attempted').notNull().default(0)},t=>[index('broadcast_ip_created').on(t.ip,t.created),index('broadcast_user_created').on(t.user,t.created)]);

export const lotterySettings=sqliteTable('lottery_settings',{id:integer('id').primaryKey(),open:integer('open').notNull().default(0),groups:integer('groups').notNull().default(13),updated:integer('updated').notNull()});
export const ticketMail=sqliteTable('ticket_mail',{ticket:integer('ticket').primaryKey(),state:text('state').notNull().default('pending'),attempted:integer('attempted').notNull().default(0),generation:integer('generation').notNull().default(0)});
export const gameRounds=sqliteTable('game_rounds',{id:text('id').primaryKey(),user:text('user').notNull(),game:text('game').notNull(),question:text('question').notNull(),letters:text('letters').notNull().default(''),attempts:integer('attempts').notNull().default(0),solved:integer('solved').notNull().default(0),created:integer('created').notNull(),expires:integer('expires').notNull(),pageId:text('page_id')},t=>[index('game_rounds_user_created').on(t.user,t.created)]);
export const eventControl=sqliteTable('event_control',{id:integer('id').primaryKey(),draft:text('draft').notNull(),published:text('published').notNull(),revision:integer('revision').notNull().default(0),updated:integer('updated').notNull()});
export const eventAudit=sqliteTable('event_audit',{id:text('id').primaryKey(),action:text('action').notNull(),created:integer('created').notNull(),revision:integer('revision').notNull()});
export const overlayState=sqliteTable('overlay_state',{id:integer('id').primaryKey(),ticket:integer('ticket'),visible:integer('visible').notNull().default(0),revision:integer('revision').notNull().default(0),updated:integer('updated').notNull()});

export const gameCompletions=sqliteTable('game_completions',{
 user:text('user').notNull(),game:text('game').notNull(),question:text('question').notNull()
},t=>[uniqueIndex('game_completions_user_game_question').on(t.user,t.game,t.question)]);

export const supportGuestRate = sqliteTable('support_guest_rate', {
  client: text('client').primaryKey(),
  attempts: integer('attempts').notNull(),
  expires: integer('expires').notNull(),
}, table => [index('support_guest_rate_expires').on(table.expires)]);

export const cancelledTickets=sqliteTable('cancelled_tickets',{
 id:integer('id').primaryKey(),created:integer('created').notNull()
});

export const metrikaSettings = sqliteTable('metrika_settings', {
  id: integer('id').primaryKey().notNull(),
  counterId: text('counter_id').notNull(),
  enabled: integer('enabled').notNull(),
  webvisor: integer('webvisor').notNull(),
});
