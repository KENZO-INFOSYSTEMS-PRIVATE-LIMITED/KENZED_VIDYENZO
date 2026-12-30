'use strict';

const actions = {
  ...require('./admissions'),
  ...require('./admin'),
  ...require('./academics'),
  ...require('./finance'),
  ...require('./hr'),
  ...require('./campus'),
  ...require('./engagement'),
  ...require('./portals'),
};

// Read-only actions are not written to the audit trail
const READS = new Set([
  'pipeline',
  'campaign.report',
  'roles.get',
  'settings.get',
  'attendance.sheet',
  'attendance.summary',
  'exam.sheet',
  'results',
  'completion.check',
  'obe.attainment',
  'trial',
  'koha.search',
  'hostel.occupancy',
  'election.list',
  'survey.open',
  'survey.results',
  'inbox',
  'inbox.read',
  'portal.student',
  'portal.faculty',
  'portal.applicant',
  'timetable.grid',
  'calendar.month',
  'dashboard',
  'analytics',
]);

const ASYNC = new Set(['koha.search', 'outbox.flush']);

module.exports = { actions, READS, ASYNC };
