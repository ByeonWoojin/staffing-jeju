export type UserRole = "staff" | "owner" | "admin";

export type JobStatus = "open" | "closed" | "hidden";

export type ApplicationStatus =
  | "submitted"
  | "viewed"
  | "accepted"
  | "rejected"
  | "canceled";

export type GenderCondition = "any" | "male" | "female";

export type ExperienceStatus = "none" | "experienced";

export type StipendType = "none" | "provided" | "negotiable" | "custom";

export interface Profile {
  id: string;
  role: UserRole;
  name: string;
  phone: string | null;
  email: string | null;
  created_at: string;
  updated_at: string;
}

export interface Guesthouse {
  id: string;
  owner_id: string;
  name: string;
  region: string;
  address_text: string;
  map_url: string | null;
  contact_method: string;
  description: string | null;
  created_at: string;
  updated_at: string;
}

export interface GuesthousePhoto {
  id: string;
  guesthouse_id: string;
  owner_id: string;
  photo_path: string;
  alt_text: string | null;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

export interface JobPost {
  id: string;
  guesthouse_id: string;
  owner_id: string;
  slug: string;
  title: string;
  recruit_count: number;
  gender_condition: GenderCondition;
  age_condition: string | null;
  work_start_date: string;
  min_work_period: string;
  work_content: string;
  work_time: string;
  work_days_per_week: number;
  off_days_per_week: number;
  stipend_type: StipendType;
  stipend_description: string | null;
  provides_accommodation: boolean;
  provides_meal: boolean;
  has_party: boolean;
  party_description: string | null;
  is_urgent: boolean;
  last_urgent_marked_at: string | null;
  preferred_conditions: string | null;
  caution: string | null;
  extra_info: string | null;
  description: string | null;
  /** 한 모집글 안의 여러 자리 (2개 이상일 때만). 모양: src/lib/job-import/standard.ts RoleFields */
  roles?: import("@/lib/job-import/standard").RoleFields[];
  /** 표준 양식 칸 (마이그레이션 024). 예전 공고는 비어 있다. */
  schedule_type?: "cycle" | "monthly" | null;
  monthly_work_days?: number | null;
  schedule_flexible?: boolean | null;
  tagline?: string | null;
  age_min?: number | null;
  age_max?: number | null;
  work_shifts?: import("@/lib/job-import/standard").PostFields["work_shifts"];
  daily_hours?: string | null;
  work_tasks?: string[];
  meal_types?: string[];
  party_kind?: "none" | "party" | "potluck" | null;
  party_required?: boolean | null;
  room_type?: "private" | "double" | "dorm" | null;
  room_gender_separated?: boolean | null;
  perks?: string[];
  intro_vibe?: string | null;
  intro_daily?: string | null;
  status: JobStatus;
  recruitment_cycle: number;
  bumped_at: string;
  last_bumped_at: string | null;
  bump_count: number;
  created_at: string;
  updated_at: string;
}

export interface JobPostPhoto {
  id: string;
  job_post_id: string;
  owner_id: string;
  photo_path: string;
  alt_text: string | null;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

export interface StaffFavoriteGuesthouse {
  id: string;
  staff_id: string;
  guesthouse_id: string;
  created_at: string;
}

export interface Application {
  id: string;
  job_post_id: string;
  staff_id: string;
  recruitment_cycle: number;
  name: string;
  age: number;
  gender: GenderCondition;
  phone: string;
  representative_photo_path: string;
  available_start_date: string;
  available_work_period: string;
  experience_status: ExperienceStatus;
  introduction: string;
  status: ApplicationStatus;
  created_at: string;
  updated_at: string;
}

export type JobPostFormData = Omit<
  JobPost,
  | "id"
  | "guesthouse_id"
  | "owner_id"
  | "slug"
  | "status"
  | "recruitment_cycle"
  | "bumped_at"
  | "last_bumped_at"
  | "last_urgent_marked_at"
  | "bump_count"
  | "created_at"
  | "updated_at"
>;

export type GuesthouseFormData = Omit<
  Guesthouse,
  "id" | "owner_id" | "created_at" | "updated_at"
>;
