export interface DepartmentLeaderSummary {
  readonly id: string;
  readonly username: string;
  readonly displayName: string;
  readonly avatarUrl: string | null;
}

export interface DepartmentRecord {
  readonly id: string;
  readonly parentId: string | null;
  readonly code: string;
  readonly name: string;
  readonly leaderUserId: string | null;
  readonly leaderName: string;
  readonly leader?: DepartmentLeaderSummary | null;
  readonly sortOrder: number;
  readonly enabled: boolean;
  readonly description: string;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface DepartmentTreeNode extends DepartmentRecord {
  readonly leader: DepartmentLeaderSummary | null;
  readonly userCount: number;
  readonly totalUserCount: number;
  readonly children: readonly DepartmentTreeNode[];
}

export interface CreateDepartmentInput {
  readonly parentId: string | null;
  readonly code: string;
  readonly name: string;
  readonly leaderUserId?: string | null;
  readonly leaderName: string;
  readonly sortOrder: number;
  readonly enabled: boolean;
  readonly description: string;
}

export interface UpdateDepartmentInput {
  readonly parentId: string | null;
  readonly name?: string;
  readonly leaderUserId?: string | null;
  readonly leaderName?: string;
  readonly sortOrder?: number;
  readonly enabled?: boolean;
  readonly description?: string;
}

export type DepartmentReorderDirection = 'up' | 'down';
