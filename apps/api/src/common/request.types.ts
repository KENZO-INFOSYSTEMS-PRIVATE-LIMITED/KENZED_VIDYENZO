import type { Request } from 'express';

export interface SessionUser {
  id: number;
  username: string;
  name: string;
  role: string;
  active: number;
  student_id: number | null;
  employee_id: number | null;
  must_change: number;
  batch_id: number | null;
  perms: Record<string, number>;
  kind: 'applicant' | 'student' | 'employee';
}

export interface VidyenzoRequest extends Request {
  user?: SessionUser;
  vzToken?: string;
}
