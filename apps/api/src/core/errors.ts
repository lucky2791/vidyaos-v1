/** A known, user-facing error. Anything else becomes a 500 with no internal details. */
export class AppError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
  }
}

export const badRequest = (message: string, details?: unknown) => new AppError(400, 'BAD_REQUEST', message, details);
export const unauthorized = (message = 'Please sign in again.') => new AppError(401, 'UNAUTHORIZED', message);
export const forbidden = (message = 'You do not have permission for this action.') =>
  new AppError(403, 'FORBIDDEN', message);
export const notFound = (what = 'Record') => new AppError(404, 'NOT_FOUND', `${what} not found.`);
export const conflict = (message: string, details?: unknown) => new AppError(409, 'CONFLICT', message, details);
export const tooMany = (message: string) => new AppError(429, 'LIMIT_EXCEEDED', message);

/** Maps Postgres constraint errors to readable API errors. */
export function fromPgError(err: any): AppError | null {
  if (!err || typeof err.code !== 'string') return null;
  const constraint: string = err.constraint_name ?? err.constraint ?? '';
  switch (err.code) {
    case '23505':
      return conflict(uniqueMessage(constraint), { constraint });
    case '23503':
      return conflict('This record is linked to other records and cannot be changed this way.', { constraint });
    case '23514':
      return badRequest('A value is outside the allowed range.', { constraint });
    case '22P02':
      return badRequest('An id or value has the wrong format.');
    case '42501':
      return forbidden('Access denied by data isolation policy.');
    default:
      return null;
  }
}

function uniqueMessage(constraint: string): string {
  const known: Record<string, string> = {
    students_school_id_admission_no_key: 'A student with this admission number already exists.',
    users_email_uq: 'A user with this email already exists.',
    users_phone_uq: 'A user with this phone number already exists.',
    classes_school_id_name_key: 'A class with this name already exists.',
    sections_class_id_name_key: 'This class already has a section with that name.',
    fee_heads_school_id_code_key: 'A fee head with this code already exists.',
    invoices_student_id_period_label_key: 'An invoice for this period already exists for the student.',
    schools_code_key: 'A school with this code already exists.',
    roles_school_id_key_key: 'A role with this key already exists.',
    holidays_school_id_date_key: 'A holiday already exists on this date.',
    exams_academic_year_id_name_key: 'An exam with this name already exists this year.',
    timetable_teacher_clash_uq: 'This teacher already has another class in this period.',
  };
  return known[constraint] ?? 'This record already exists.';
}
