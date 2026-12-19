import type { Page, Pagination } from '../../common/pagination.js';
export const DICT_COLORS = [
  'default',
  'secondary',
  'outline',
  'destructive',
  'success',
  'warning',
] as const;

export type DictColor = (typeof DICT_COLORS)[number];

export interface DictTypeRecord {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly description: string;
  readonly isSystem: boolean;
  readonly enabled: boolean;
  readonly itemCount: number;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface DictItemRecord {
  readonly id: string;
  readonly dictTypeId: string;
  readonly label: string;
  readonly value: string;
  readonly sortOrder: number;
  readonly color: DictColor;
  readonly enabled: boolean;
  readonly description: string;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface DictOptionItem {
  readonly label: string;
  readonly value: string;
  readonly color: DictColor;
  readonly sortOrder: number;
  readonly description: string;
}

export interface DictTypeListQuery {
  readonly keyword?: string;
  readonly enabledOnly?: boolean;
}

export type DictTypeListResult = Page<DictTypeRecord>;

export interface DictItemListQuery extends Pagination {
  readonly dictTypeId: string;
  readonly keyword?: string;
  readonly enabledOnly?: boolean;
}

export type DictItemListResult = Page<DictItemRecord>;

export interface CreateDictTypeInput {
  readonly code: string;
  readonly name: string;
  readonly description: string;
  readonly enabled: boolean;
}

export interface UpdateDictTypeInput {
  readonly name: string;
  readonly description: string;
  readonly enabled: boolean;
}

export interface CreateDictItemInput {
  readonly dictTypeId: string;
  readonly label: string;
  readonly value: string;
  readonly sortOrder: number;
  readonly color: DictColor;
  readonly enabled: boolean;
  readonly description: string;
}

export type UpdateDictItemInput =
  | Omit<CreateDictItemInput, 'dictTypeId'>
  | Pick<CreateDictItemInput, 'sortOrder'>;
