import * as admissions from './admissions';
import * as admin from './admin';
import * as academics from './academics';
import * as finance from './finance';
import * as hr from './hr';
import * as campus from './campus';
import * as engagement from './engagement';
import * as portals from './portals';


const actions = {
  ...admissions.actions,
  ...admin.actions,
  ...academics.actions,
  ...finance.actions,
  ...hr.actions,
  ...campus.actions,
  ...engagement.actions,
  ...portals.actions,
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

export { actions, READS, ASYNC };
