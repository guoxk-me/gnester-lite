import {
  Column,
  Entity,
  PrimaryGeneratedColumn,
  CreateDateColumn,
  UpdateDateColumn,
} from 'typeorm';
// AI modified: keep export payloads and authorization snapshots out of status reads.
@Entity('background_tasks')
export class BackgroundTaskEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column({ name: 'owner_id', type: 'uuid' }) ownerId!: string;
  @Column({ type: 'varchar', length: 20 }) status!:
    'queued' | 'running' | 'completed' | 'failed' | 'cancelled';
  // AI modified: retries share the task ID but never the worker's claim.
  @Column({ name: 'run_id', type: 'uuid', nullable: true, select: false })
  runId!: string | null;
  @Column({ type: 'integer', default: 0 }) progress!: number;
  @Column({
    name: 'allowed_ids',
    type: 'uuid',
    array: true,
    nullable: true,
    select: false,
  })
  allowedIds!: string[] | null;
  @Column({ type: 'jsonb', nullable: true, select: false }) output!:
    | {
        id: string;
        originalName: string;
        mimeType: string;
        sizeBytes: number;
        uploaderId: string | null;
      }[]
    | null;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
