export type {
  AuthUser,
  BootEntity,
  BootModule,
  BootPayload,
  EntityActionDef,
  FieldDef,
  FieldType,
  ModuleDef,
  ModuleViewDef,
} from '@vidyenzo/shared';

export interface OptionItem {
  id: number | string;
  label: string;
}

export interface PublicInfo {
  institute?: string;
  open?: boolean;
  demo?: boolean;
  programs: OptionItem[];
}
