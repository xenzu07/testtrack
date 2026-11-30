// CvSU student numbers: 9 digits, the first four the year of entry (e.g. 202410231).
// An empty string is accepted on edit and clears the number.
export const STUDENT_NUMBER = /^(\d{9})?$/;
export const STUDENT_NUMBER_MESSAGE = 'Student number must have 9 digits, e.g. 202410231';

/** The stored value: only for student reporters, else null. */
export function studentNumberFor(role: string, userType: string | null | undefined, value: string | null | undefined) {
  if (role !== 'REPORTER' || userType?.toLowerCase() !== 'student') return null;
  return value?.trim() || null;
}
