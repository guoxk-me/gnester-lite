import { Column, CreateDateColumn, Entity, PrimaryColumn } from 'typeorm';

// AI modified: batch operations have a small receipt instead of a resource reference.
@Entity('completed_writes')
export class CompletedWrite {
  // AI modified: retention starts when the write and its receipt commit together.
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @PrimaryColumn({ name: 'account_id', type: 'uuid' })
  accountId!: string;

  @PrimaryColumn({ type: 'varchar', length: 32 })
  operation!: string;

  @PrimaryColumn({ name: 'operation_id', type: 'uuid' })
  operationId!: string;

  @Column({ type: 'varchar', length: 64 })
  fingerprint!: string;

  @Column({ name: 'resource_id', type: 'uuid', nullable: true })
  resourceId!: string | null;
  @Column({ type: 'jsonb', nullable: true })
  result!: Record<string, unknown> | null;
}
