export interface DepartmentRecord {
  readonly id: string;
  readonly parentId: string | null;
  readonly code: string;
  readonly name: string;
  readonly leaderName: string;
  readonly sortOrder: number;
  readonly enabled: boolean;
  readonly description: string;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface DepartmentTreeNode extends DepartmentRecord {
  readonly userCount: number;
  readonly children: readonly DepartmentTreeNode[];
}

export interface CreateDepartmentInput {
  readonly parentId: string | null;
  readonly code: string;
  readonly name: string;
  readonly leaderName: string;
  readonly sortOrder: number;
  readonly enabled: boolean;
  readonly description: string;
}

export interface UpdateDepartmentInput {
  readonly parentId: string | null;
  readonly name: string;
  readonly leaderName: string;
  readonly sortOrder: number;
  readonly enabled: boolean;
  readonly description: string;
}
