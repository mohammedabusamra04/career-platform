import type { UserPreferences } from '../modules/preferences/preference.types.js';
import type {
  Specialization,
  RegionPreference,
  MarketScope,
  FrameworkFilterMode,
} from '../modules/preferences/preference.taxonomy.js';

export type SupportedLanguage = 'ar' | 'en';

export type PreferenceStep =
  | 'language'
  | 'specializations'
  | 'frameworks'
  | 'region'
  | 'country'
  | 'confirmation'
  | 'job-title'
  | 'work-type'
  | 'experience-level'
  | 'location'
  | 'skills';

export interface PreferenceSession {
  step: PreferenceStep;
  language?: SupportedLanguage;
  selectedSpecializations?: Specialization[];
  specEditContext?: 'onboarding' | 'settings';
  selectedFrameworks?: string[];
  selectedFrameworkMode?: FrameworkFilterMode;
  fwEditContext?: 'onboarding' | 'settings';
  fwPage?: number;
  selectedRegion?: RegionPreference;
  selectedMarkets?: MarketScope[];
  selectedCountry?: string | null;
  regionEditContext?: 'onboarding' | 'settings';
  selectedExperience?: string;
  preferences: Partial<UserPreferences>;
  jobsSort?: 'BEST_MATCH' | 'LATEST';
}
