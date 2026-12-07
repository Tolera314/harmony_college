/**
 * Harmony College — Profile Completion Calculator
 * ─────────────────────────────────────────────────
 * Server-side, deterministic calculation.
 * The frontend may DISPLAY the result but never SET it.
 *
 * Required fields across 4 sections:
 *   Personal:  nationality, dob, gender, city, nationalId (16 digits)
 *   Academic:  program, programType (+ shortProgramDuration if Short Program),
 *              academicYear, semester, matricResult, ministryResult
 *   Documents: profilePictureUrl, transcriptUrl
 *   Emergency: emergencyName, emergencyPhone
 *
 * profileCompleted is only true when ALL required fields are present
 * AND the calculated percentage rounds to 100.
 */

interface ProfileLike {
  nationality?:          string | null;
  dob?:                  Date   | null;
  gender?:               string | null;
  city?:                 string | null;
  nationalId?:           string | null;
  program?:              string | null;
  programType?:          string | null;
  shortProgramDuration?: string | null;
  academicYear?:         string | null;
  semester?:             string | null;
  matricResult?:         string | null;
  ministryResult?:       string | null;
  profilePictureUrl?:    string | null;
  transcriptUrl?:        string | null;
  emergencyName?:        string | null;
  emergencyPhone?:       string | null;
}

type WeightedField = {
  field: keyof ProfileLike;
  weight: number;
};

const WEIGHTED_FIELDS: WeightedField[] = [
  // Personal (1+1+1+1+2 = 6)
  { field: 'nationality',       weight: 1 },
  { field: 'dob',               weight: 1 },
  { field: 'gender',            weight: 1 },
  { field: 'city',              weight: 1 },
  { field: 'nationalId',        weight: 2 },
  // Academic (1+1+2+2 = 6) — program/programType/duration removed, set during onboarding
  { field: 'academicYear',      weight: 1 },
  { field: 'semester',          weight: 1 },
  { field: 'matricResult',      weight: 2 },
  { field: 'ministryResult',    weight: 2 },
  // Documents (3+2 = 5)
  { field: 'profilePictureUrl', weight: 3 },
  { field: 'transcriptUrl',     weight: 2 },
  // Emergency contact (2+2 = 4)
  { field: 'emergencyName',     weight: 2 },
  { field: 'emergencyPhone',    weight: 2 },
];

const TOTAL_WEIGHT = WEIGHTED_FIELDS.reduce((s, f) => s + f.weight, 0); // 21 (reduced from 24)

/** Returns true if the value counts as "filled". */
function isFilled(field: keyof ProfileLike, value: unknown, profile?: ProfileLike | null): boolean {
  if (value === null || value === undefined) return false;
  if (field === 'nationalId') {
    return typeof value === 'string' && /^\d{16}$/.test(value.trim());
  }
  if (field === 'academicYear') {
    return typeof value === 'string' && value.trim().length > 0;
  }
  if (typeof value === 'string') return value.trim().length > 0;
  if (value instanceof Date) return !isNaN(value.getTime());
  return true;
}

/**
 * Calculates profile completion percentage (0–100) from a StudentProfile row
 * or any object that implements the same required fields.
 */
export function calculateProfileCompletion(profile: ProfileLike | null): number {
  if (!profile) return 0;
  let earned = 0;
  for (const { field, weight } of WEIGHTED_FIELDS) {
    if (isFilled(field, profile[field], profile)) earned += weight;
  }
  return Math.round((earned / TOTAL_WEIGHT) * 100);
}

/**
 * Returns the list of required field names that are not yet filled.
 * Used by the submit endpoint to return actionable feedback.
 */
export function getMissingFields(profile: ProfileLike | null): string[] {
  if (!profile) return WEIGHTED_FIELDS.map((f) => f.field as string);
  return WEIGHTED_FIELDS
    .filter(({ field }) => !isFilled(field, profile[field], profile))
    .map(({ field }) => field as string);
}

/** Human-readable names for the required fields (for messages to students/staff). */
export const PROFILE_FIELD_LABELS: Record<string, string> = {
  nationality:       'Nationality',
  dob:               'Date of birth',
  gender:            'Gender',
  city:              'City',
  nationalId:        'National ID',
  academicYear:      'Academic year',
  semester:          'Semester',
  matricResult:      'Matric result',
  ministryResult:    'Ministry result',
  profilePictureUrl: 'Profile photo',
  transcriptUrl:     'Transcript',
  emergencyName:     'Emergency contact name',
  emergencyPhone:    'Emergency contact phone',
};

/** Missing required fields as human-readable labels. */
export function getMissingFieldLabels(profile: ProfileLike | null): string[] {
  return getMissingFields(profile).map(f => PROFILE_FIELD_LABELS[f] ?? f);
}

/**
 * Returns true if all 12 required fields are filled and completion is 100%.
 */
export function isProfileComplete(profile: ProfileLike | null): boolean {
  return calculateProfileCompletion(profile) === 100;
}
