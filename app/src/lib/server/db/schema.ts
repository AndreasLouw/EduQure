import { sql } from 'drizzle-orm';
import {
	sqliteTable,
	text,
	integer,
	primaryKey,
	index,
	uniqueIndex,
	check
} from 'drizzle-orm/sqlite-core';

// Timestamps are UTC ISO-8601 strings ("2026-11-25T14:22:09.793Z").
// Calendar dates (sessions.date) are SAST "YYYY-MM-DD".
const nowIso = sql`(strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`;

export const people = sqliteTable(
	'people',
	{
		id: text('id').primaryKey(),
		name: text('name').notNull(),
		surname: text('surname').notNull(),
		grade: integer('grade'),
		tagUid: text('tag_uid'),
		active: integer('active', { mode: 'boolean' }).notNull().default(true),
		// Supabase persons.id, kept only to trace the one-off migration
		legacyId: text('legacy_id'),
		createdAt: text('created_at').notNull().default(nowIso),
		updatedAt: text('updated_at').notNull().default(nowIso)
	},
	(t) => [uniqueIndex('people_tag_uid_unique').on(t.tagUid)]
);

export const groups = sqliteTable(
	'groups',
	{
		id: text('id').primaryKey(),
		type: text('type', { enum: ['choir', 'class'] }).notNull(),
		name: text('name').notNull(),
		year: integer('year').notNull(),
		createdAt: text('created_at').notNull().default(nowIso)
	},
	(t) => [
		check('groups_type_check', sql`${t.type} IN ('choir', 'class')`),
		uniqueIndex('groups_type_name_year_unique').on(t.type, t.name, t.year)
	]
);

export const memberships = sqliteTable(
	'memberships',
	{
		groupId: text('group_id')
			.notNull()
			.references(() => groups.id, { onDelete: 'cascade' }),
		personId: text('person_id')
			.notNull()
			.references(() => people.id, { onDelete: 'cascade' }),
		createdAt: text('created_at').notNull().default(nowIso)
	},
	(t) => [primaryKey({ columns: [t.groupId, t.personId] })]
);

export const teachers = sqliteTable(
	'teachers',
	{
		// Always stored lower-case
		email: text('email').primaryKey(),
		role: text('role', { enum: ['admin', 'teacher'] }).notNull(),
		displayName: text('display_name'),
		// Deactivate instead of deleting so group links and audit references stay intact
		active: integer('active', { mode: 'boolean' }).notNull().default(true),
		createdAt: text('created_at').notNull().default(nowIso),
		updatedAt: text('updated_at').notNull().default(nowIso)
	},
	(t) => [check('teachers_role_check', sql`${t.role} IN ('admin', 'teacher')`)]
);

export const groupTeachers = sqliteTable(
	'group_teachers',
	{
		groupId: text('group_id')
			.notNull()
			.references(() => groups.id, { onDelete: 'cascade' }),
		teacherEmail: text('teacher_email')
			.notNull()
			.references(() => teachers.email)
	},
	(t) => [primaryKey({ columns: [t.groupId, t.teacherEmail] })]
);

export const schedules = sqliteTable(
	'schedules',
	{
		id: text('id').primaryKey(),
		groupId: text('group_id')
			.notNull()
			.references(() => groups.id, { onDelete: 'cascade' }),
		// 1 = Monday ... 7 = Sunday (ISO)
		weekday: integer('weekday').notNull(),
		startsAt: text('starts_at').notNull(), // "HH:MM" SAST
		endsAt: text('ends_at').notNull()
	},
	(t) => [
		check('schedules_weekday_check', sql`${t.weekday} BETWEEN 1 AND 7`),
		uniqueIndex('schedules_group_weekday_unique').on(t.groupId, t.weekday)
	]
);

export const sessions = sqliteTable(
	'sessions',
	{
		id: text('id').primaryKey(),
		groupId: text('group_id')
			.notNull()
			.references(() => groups.id, { onDelete: 'cascade' }),
		date: text('date').notNull(),
		startsAt: text('starts_at').notNull(),
		endsAt: text('ends_at').notNull()
	},
	(t) => [uniqueIndex('sessions_group_date_unique').on(t.groupId, t.date)]
);

export const attendance = sqliteTable(
	'attendance',
	{
		sessionId: text('session_id')
			.notNull()
			.references(() => sessions.id, { onDelete: 'cascade' }),
		personId: text('person_id')
			.notNull()
			.references(() => people.id, { onDelete: 'cascade' }),
		status: text('status', { enum: ['present', 'excused', 'absent'] }).notNull(),
		source: text('source', { enum: ['tag', 'manual'] }).notNull(),
		timeIn: text('time_in'),
		// Class sessions only: null = not checked (or absent)
		homeworkDone: integer('homework_done', { mode: 'boolean' }),
		updatedBy: text('updated_by').notNull(),
		updatedAt: text('updated_at').notNull().default(nowIso),
		// Set when a tag scan upgraded a manual absent to present; a teacher should review it (#25 clears it)
		upgradedAt: text('upgraded_at')
	},
	(t) => [
		primaryKey({ columns: [t.sessionId, t.personId] }),
		check('attendance_status_check', sql`${t.status} IN ('present', 'excused', 'absent')`),
		check('attendance_source_check', sql`${t.source} IN ('tag', 'manual')`)
	]
);

export const devices = sqliteTable('devices', {
	id: text('id').primaryKey(),
	name: text('name').notNull(),
	// sha256 of the bearer token; the token itself is shown once and never stored
	tokenHash: text('token_hash').notNull(),
	revokedAt: text('revoked_at'),
	createdAt: text('created_at').notNull().default(nowIso)
});

export const scans = sqliteTable(
	'scans',
	{
		id: text('id').primaryKey(),
		tagUid: text('tag_uid').notNull(),
		deviceId: text('device_id')
			.notNull()
			.references(() => devices.id),
		at: text('at').notNull(),
		// Resolved when the scan arrives, so reassigning a tag never rewrites history
		personId: text('person_id').references(() => people.id, { onDelete: 'set null' }),
		receivedAt: text('received_at').notNull().default(nowIso)
	},
	(t) => [index('scans_at_idx').on(t.at)]
);

// Append-only and hash-chained. Triggers that enforce this live in the
// custom migration drizzle/0001_audit_log_protection.sql.
// Never store personal values here: IDs and changed field names only, so
// erasing a person leaves these rows pseudonymous and the chain intact.
export const auditLog = sqliteTable(
	'audit_log',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		at: text('at').notNull(),
		actorType: text('actor_type', { enum: ['teacher', 'device', 'system'] }).notNull(),
		actorId: text('actor_id').notNull(),
		action: text('action').notNull(),
		entityType: text('entity_type'),
		entityId: text('entity_id'),
		groupId: text('group_id'),
		changes: text('changes'),
		ip: text('ip'),
		requestId: text('request_id'),
		prevHash: text('prev_hash').notNull(),
		hash: text('hash').notNull()
	},
	(t) => [
		check('audit_actor_type_check', sql`${t.actorType} IN ('teacher', 'device', 'system')`),
		index('audit_at_idx').on(t.at),
		index('audit_actor_idx').on(t.actorId),
		index('audit_entity_idx').on(t.entityType, t.entityId)
	]
);
