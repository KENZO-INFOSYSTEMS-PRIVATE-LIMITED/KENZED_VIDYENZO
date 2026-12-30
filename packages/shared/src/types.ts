export type FieldType =
  | 'text'
  | 'long'
  | 'num'
  | 'money'
  | 'date'
  | 'time'
  | 'bool'
  | 'email'
  | 'phone'
  | 'select'
  | 'ref'
  | 'file'
  | 'role'
  | 'password';

export interface FieldDef {
  name: string;
  type: FieldType;
  label: string;
  req?: 1;
  unique?: 1;
  ro?: 1;
  hidden?: 1;
  opts?: string[];
  ref?: string;
  none?: string;
  current?: string;
}

export interface ModuleViewDef {
  id: string;
  label: string;
  level?: number;
}

export interface ModuleDef {
  id: string;
  n: number;
  name: string;
  group: string;
  desc: string;
  views: ModuleViewDef[];
}

export interface EntityActionDef {
  name?: string;
  label: string;
  level?: number;
  module?: string;
  when?: Record<string, Array<string | number | null>>;
  form?: FieldDef[];
  confirm?: string;
  print?: string;
  download?: 1;
  self?: 1;
}

export interface SelfRuleDef {
  where: string;
  own?: string;
  create?: string[];
  edit?: string[];
  editWhen?: Record<string, Array<string | number>>;
}

export interface EntityDef {
  key: string;
  module: string;
  label: string;
  title: string;
  fields: FieldDef[];
  actions: EntityActionDef[];
  self: Record<string, SelfRuleDef>;
  pub?: 1;
  locked?: 1;
  noCreate?: 1;
  noEdit?: 1;
  noDelete?: 1;
  courseScoped?: 1;
  sort?: string;
  desc?: 1;
  uniq?: string;
  filter?: string;
  ownerEdit?: string;
}

export interface AuthUser {
  id: number;
  name: string;
  username: string;
  role: string;
  roleName: string;
  kind: 'applicant' | 'student' | 'employee';
  student_id: number | null;
  employee_id: number | null;
  mustChange: boolean;
}

export interface BootEntity {
  key: string;
  module: string;
  label: string;
  fields: FieldDef[];
  selfOnly: boolean;
  create: boolean;
  edit: boolean;
  del: boolean;
  ownerEdit: boolean;
  import: boolean;
  createFields: string[] | null;
  editFields: string[] | null;
  editWhen: Record<string, Array<string | number>> | null;
  actions: EntityActionDef[];
}

export interface BootModule extends ModuleDef {
  level: number;
  entities: string[];
}

export interface BootPayload {
  user: AuthUser;
  groups: string[];
  modules: BootModule[];
  entities: Record<string, BootEntity>;
  roles: Record<string, string>;
  institute: string;
  demo: boolean;
  unread: number;
}
