export const READS = new Set([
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

export const ASYNC = new Set(['koha.search', 'outbox.flush']);

export { createAdmissionsActions } from './admissions';
export { createAdminActions } from './admin';
export { createAcademicsActions } from './academics';
export { createFinanceActions } from './finance';
export { createHrActions } from './hr';
export { createCampusActions } from './campus';
export { createEngagementActions } from './engagement';
export { createPortalsActions } from './portals';
