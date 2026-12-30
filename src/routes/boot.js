'use strict';
const { val, setting } = require('../core/db');
const { GROUPS, MODULES, ENTITIES, ROLES } = require('../domain/model');
const A = require('../core/auth');
const { visible } = require('../core/repository');

function buildBoot(u, isDemo) {
  const ents = {};
  for (const e of Object.values(ENTITIES)) {
    const a = A.access(u, e);
    if (a.where === null) continue;
    ents[e.key] = {
      key: e.key,
      module: e.module,
      label: e.label,
      fields: visible(e),
      selfOnly: !!a.selfOnly,
      create: !!a.create,
      edit: !!a.edit,
      del: !!a.del,
      ownerEdit: !!e.ownerEdit && !a.full,
      import: !!(a.full && a.create),
      createFields: a.full ? null : a.rule && a.rule.create,
      editFields: a.full || e.ownerEdit ? null : a.rule && a.rule.edit,
      editWhen: a.full ? null : a.rule && a.rule.editWhen,
      actions: e.actions.filter(x => x.name ? A.level(u, x.module || e.module) >= (x.level || 2) : (x.self && a.where) || A.level(u, x.module || e.module) >= 1),
    };
  }
  const mods = MODULES
    .map(m => ({
      ...m,
      level: A.level(u, m.id),
      views: m.views.filter(v => A.viewAllowed(u, m, v)),
      entities: Object.values(ents).filter(e => e.module === m.id).map(e => e.key),
    }))
    .filter(m => m.views.length || m.entities.length);

  return {
    user: {
      id: u.id,
      name: u.name,
      username: u.username,
      role: u.role,
      roleName: ROLES[u.role],
      kind: u.kind,
      student_id: u.student_id,
      employee_id: u.employee_id,
      mustChange: !!u.must_change,
    },
    groups: GROUPS,
    modules: mods,
    entities: ents,
    roles: ROLES,
    institute: setting('institute_name'),
    demo: isDemo,
    unread: val('SELECT count(*) FROM notifications WHERE user_id=? AND seen=0', u.id),
  };
}

module.exports = { buildBoot };
