import type { LibraryCategoryId } from '../types/block';

export interface LibraryCategoryMeta {
  id: LibraryCategoryId;
  label: string;
  shortLabel: string;
}

export const LIBRARY_CATEGORIES: LibraryCategoryMeta[] = [
  { id: 'FAVORITES', label: '☆ 常用', shortLabel: '☆常用' },
  { id: 'PE', label: '1. PE管', shortLabel: 'PE管' },
  { id: 'GIP', label: '2. GIP管', shortLabel: 'GIP管' },
  { id: 'CIP', label: '3. CIP管', shortLabel: 'CIP管' },
  { id: 'REGULATOR', label: '4. 整壓器', shortLabel: '整壓器' },
  { id: 'GPS', label: '5. GPS', shortLabel: 'GPS' },
  { id: 'FRAME_BLOCK', label: '6. 圖表', shortLabel: '圖表' },
];

export const DEFAULT_FAVORITE_BLOCK_IDS: string[] = [
  'pe_pipe_iso',
  'pe_pipe_omit',
  'pe_existing_pipe',
  'pe_elbow_90',
  'pe_tee_saddle',
  'pe_ball_valve',
  'valve_box_small',
  'vi_ditch_sleeve',
  'gip_riser_valve',
  'building_line',
  'gps_of_dp',
  'frame_sinchung_std',
];
