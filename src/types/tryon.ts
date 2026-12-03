export type GarmentCategory = "top" | "bottom";
export type GarmentSize = "S" | "M" | "L" | "XL";
export type FitStatus = "too_tight" | "tight" | "good" | "loose";

export interface GarmentVariant {
  size: GarmentSize;
  glb_path: string;
  glb_size_kb: number;
  vertex_count: number;
  face_count: number;
  measurements_cm: Record<string, number>;
}

export interface GarmentMetadata {
  garment_id: string;
  name: string;
  brand_style: string;
  category: GarmentCategory;
  rig_version: string;
  skeleton_joints: number;
  fabric_type: string;
  fabric_stretch_pct: { warp: number; weft: number };
  thickness_mm: number;
  ease_cm: Record<string, number>;
  color_hex: string;
  sizes: GarmentSize[];
  variants: Record<GarmentSize, GarmentVariant>;
}

export interface GarmentCatalog {
  schema_version: string;
  rig_version: string;
  garment_count: number;
  total_size_variants: number;
  garments: GarmentMetadata[];
}

export interface AvatarMeasurements {
  height: number;
  chest: number;
  waist: number;
  hips: number;
  shoulder_width: number;
  inseam: number;
}

export interface AvatarProfile {
  avatar_id: string;
  body_type: string;
  rig_version: string;
  reconstruction_mode?: string;
  measurements_cm: AvatarMeasurements;
  /** Extra body measurements taken from the photo-built 3D body (cm): waist, hips, chest, neck, thigh, calf... */
  estimated_cm?: Record<string, number>;
  /** The 22 body joints (metres, in the avatar file's coordinates), stored so the website can dress the body. */
  skeleton?: { joint_names: string[]; positions_m: number[][] };
  files: {
    obj: string;
    glb: string;
    glb_size_kb: number;
  };
}

export interface RegionFitScore {
  fit: FitStatus;
  body_cm: number;
  garment_cm: number;
  delta_cm: number;
  required_stretch_pct: number;
  max_stretch_pct: number;
}

export interface TryOnFitResponse {
  fit_job_id: string;
  cached: boolean;
  latency_ms: number;
  fitted_glb_path: string;
  glb_size_kb: number;
  fit_summary: {
    overall_score: number;
    recommended_size: GarmentSize;
    primary_issue: string;
  };
  region_scores: Record<string, RegionFitScore>;
}
