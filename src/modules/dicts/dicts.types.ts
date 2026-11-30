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

export interface DictTypeListResult {
  readonly records: readonly DictTypeRecord[];
  readonly total: number;
}

export interface DictItemListQuery {
  readonly dictTypeId: string;
  readonly keyword?: string;
  readonly enabledOnly?: boolean;
  readonly page: number;
  readonly pageSize: number;
}

export interface DictItemListResult {
  readonly records: readonly DictItemRecord[];
  readonly total: number;
}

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

export interface UpdateDictItemInput {
  readonly label: string;
  readonly value: string;
  readonly sortOrder: number;
  readonly color: DictColor;
  readonly enabled: boolean;
  readonly description: string;
}
