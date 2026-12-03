import {
  Column,
  Entity,
  ForeignKey,
  Index,
  PrimaryGeneratedColumn,
  CreateDateColumn,
} from 'typeorm';
import type { JobCode, RunStatus } from './jobs.types.js';
import { ScheduledJobEntity } from './scheduled-job.entity.js';
@Entity('scheduled_job_runs')
// AI modified: the migration owns the mixed sort directions of the history index.
@Index('jobs_runs_by_job', { synchronize: false })
@Index('jobs_runs_by_time', ['startedAt'])
export class ScheduledJobRunEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @ForeignKey(() => ScheduledJobEntity, {
    name: 'scheduled_job_runs_job_id_fkey',
    onDelete: 'CASCADE',
  })
  @Column({ type: 'uuid', name: 'job_id' })
  jobId!: string;
  @Column({ type: 'text', name: 'job_code' }) jobCode!: JobCode;
  @Column({ type: 'text', name: 'trigger_type' }) triggerType!:
    | 'schedule'
    | 'manual';
  @Column({ type: 'uuid', name: 'triggered_by_user_id', nullable: true })
  triggeredByUserId!: string | null;
  @Column({ type: 'text', name: 'triggered_by_username', nullable: true })
  triggeredByUsername!: string | null;
  @Column({ type: 'text', name: 'status' }) status!: RunStatus;
  @Column({ type: 'timestamptz', name: 'started_at' }) startedAt!: Date;
  @Column({ type: 'timestamptz', name: 'finished_at', nullable: true })
  finishedAt!: Date | null;
  @Column({ type: 'integer', name: 'duration_ms', nullable: true })
  durationMs!: number | null;
  @Column({ type: 'jsonb', name: 'result_json', nullable: true }) resultJson!: {
    removed: number;
  } | null;
  @Column({ type: 'text', name: 'error_message', nullable: true })
  errorMessage!: string | null;
  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt!: Date;
}
