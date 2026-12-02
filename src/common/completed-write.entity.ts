import { Column, CreateDateColumn, Entity, PrimaryColumn } from 'typeorm';

// AI modified: keep only the fingerprint and resource reference after a confirmed write.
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

  @Column({ name: 'resource_id', type: 'uuid' })
  resourceId!: string;
}
