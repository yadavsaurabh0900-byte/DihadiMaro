export type UserRole = 'WORKER' | 'HIRER' | 'ADMIN';
export type HirerType = 'INDIVIDUAL' | 'CONTRACTOR';
export type DurationUnit = 'HOURS' | 'DAYS' | 'WEEKS';
export type ExtraCode = 'CHAI' | 'LUNCH' | 'DRINKING_WATER' | 'TRANSPORT_ALLOWANCE' | 'VIMAL' | 'CIGARETTE';

export interface RatingSummary {
  review_count: number;
  average_rating: number | null;
  display_label: string;
  is_new: boolean;
  min_threshold: number;
  completed_jobs: number;
}

export interface WorkerProfile {
  display_name: string;
  photo_url: string | null;
  work_description: string;
  service_area: string;
  area_lat: number | null;
  area_lng: number | null;
  languages: string[];
  experience_note: string;
  email?: string | null;
  email_verified?: boolean;
  profile_visibility: 'PUBLIC' | 'HIDDEN';
  rating_summary: RatingSummary;
}

export interface HirerProfile {
  display_name: string;
  hirer_type: HirerType;
  photo_url: string | null;
  service_area: string;
  area_lat: number | null;
  area_lng: number | null;
  email: string | null;
  email_verified: boolean;
  rating_summary: RatingSummary;
}

export interface UserMe {
  id: string;
  phone: string | null;
  email?: string | null;
  phone_verified: boolean;
  phone_verification_label: string;
  role: UserRole;
  status: string;
  preferred_locale: 'en' | 'hi';
  notifications_enabled: boolean;
  worker_profile: WorkerProfile | null;
  hirer_profile: HirerProfile | null;
  profile_complete: boolean;
  unread_notifications?: number;
}

export interface ExtraItem {
  code: ExtraCode;
  label: string;
}

export interface CounterOffer {
  id: string;
  application_id: string;
  original_wage: number;
  requested_wage: number;
  difference: number;
  extras: ExtraItem[];
  status: 'PENDING' | 'ACCEPTED' | 'REJECTED' | 'WITHDRAWN' | 'EXPIRED';
  created_at: string;
  responded_at: string | null;
}

export interface ApplicationItem {
  id: string;
  job_id: string;
  worker_id: string;
  group_size: number;
  status: 'PENDING' | 'ACCEPTED_AWAITING_CONFIRM' | 'CONFIRMED' | 'REJECTED' | 'WITHDRAWN' | 'EXPIRED';
  created_at: string;
  confirmed_at: string | null;
  active_counter_offer: CounterOffer | null;
  latest_counter_offer: CounterOffer | null;
  counter_offer_history: CounterOffer[];
  booking_id: string | null;
  booking_status: string | null;
  worker?: {
    id: string;
    display_name: string;
    photo_url: string | null;
    phone_verified: boolean;
    service_area: string;
    languages: string[];
    experience_note: string;
    work_description: string;
    rating_summary: RatingSummary;
    phone: string | null;
  };
  job?: {
    id: string;
    title: string;
    hirer_type: HirerType;
    wage_per_day: number;
    duration_value: number;
    duration_unit: DurationUnit;
    approximate_area: string;
    status: string;
  };
}

export interface JobPhoto {
  id: string;
  url: string;
  sort_order: number;
}

export interface JobItem {
  id: string;
  hirer_id: string;
  hirer_name: string;
  hirer_photo_url?: string | null;
  hirer_phone?: string | null;
  hirer_phone_verified: boolean;
  hirer_email_verified?: boolean;
  hirer_type: HirerType;
  hirer_rating: RatingSummary;
  bhaav_lagao_enabled: boolean;
  title: string;
  description: string;
  photos: JobPhoto[];
  workers_required: number;
  positions_remaining: number;
  duration_value: number;
  duration_unit: DurationUnit;
  wage_per_day: number;
  preferred_region?: string;
  approximate_area: string;
  distance_km: number | null;
  distance_label: string | null;
  status: 'DRAFT' | 'OPEN' | 'PAUSED' | 'FILLED' | 'CLOSED' | 'CANCELLED' | 'HIDDEN';
  version: number;
  expires_at: string;
  created_at: string;
  updated_at?: string | null;
  share_url: string;
  exact_address?: string;
  my_application: ApplicationItem | null;
  pending_applications_count?: number;
  pending_counteroffers_count?: number;
}

export interface BookingItem {
  id: string;
  job_id: string;
  application_id: string;
  group_size: number;
  status:
    | 'AWAITING_WORKER_CONFIRM'
    | 'CONFIRMED'
    | 'IN_PROGRESS'
    | 'COMPLETION_REQUESTED'
    | 'WORKER_MARKED_COMPLETE'
    | 'HIRER_MARKED_COMPLETE'
    | 'COMPLETED'
    | 'CANCELLED';
  start_code?: string | null;
  completion_code?: string | null;
  started_at?: string | null;
  completion_requested_at?: string | null;
  final_wage: number;
  agreed_extras: ExtraItem[];
  job_title: string;
  job_description: string;
  duration_value: number;
  duration_unit: DurationUnit;
  hirer_type: HirerType;
  approximate_area: string;
  exact_address: string | null;
  worker: {
    id: string;
    display_name: string;
    photo_url?: string | null;
    phone_verified: boolean;
    phone: string | null;
    rating_summary: RatingSummary;
  };
  hirer: {
    id: string;
    display_name: string;
    photo_url?: string | null;
    phone_verified: boolean;
    phone: string | null;
    rating_summary: RatingSummary;
  };
  cancellation_rules: string;
  created_at: string;
  confirmed_at: string | null;
  worker_completed_at: string | null;
  hirer_completed_at: string | null;
  completed_at: string | null;
  cancelled_by: string | null;
  cancellation_reason: string | null;
  can_rate: boolean;
  has_rated: boolean;
}

export interface NotificationItem {
  id: string;
  type: string;
  title: string;
  body: string;
  payload: Record<string, unknown>;
  read_at: string | null;
  created_at: string;
}
