import {
  Column,
  Entity,
  PrimaryGeneratedColumn,
  CreateDateColumn,
  UpdateDateColumn,
} from 'typeorm';
import type { JobCode, RunStatus } from './jobs.types.js';
@Entity('scheduled_jobs')
export class ScheduledJobEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column({ type: 'text', name: 'code', unique: true }) code!: JobCode;
  @Column({ type: 'text', name: 'name' }) name!: string;
  @Column({ type: 'text', name: 'description' }) description!: string;
  @Column({ type: 'text', name: 'cron_expression' }) cronExpression!: string;
  @Column({ type: 'boolean', name: 'enabled' }) enabled!: boolean;
  @Column({ type: 'jsonb', name: 'payload' }) payload!: {
    retentionDays: number;
  };
  @Column({ type: 'integer', name: 'timeout_ms' }) timeoutMs!: number;
  @Column({ type: 'timestamptz', name: 'next_run_at', nullable: true })
  nextRunAt!: Date | null;
  @Column({ type: 'timestamptz', name: 'last_run_at', nullable: true })
  lastRunAt!: Date | null;
  @Column({ type: 'text', name: 'last_status', nullable: true })
  lastStatus!: RunStatus | null;
  @Column({ type: 'integer', name: 'last_duration_ms', nullable: true })
  lastDurationMs!: number | null;
  @Column({ type: 'text', name: 'last_summary', nullable: true }) lastSummary!:
    | string
    | null;
  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt!: Date;
  @UpdateDateColumn({ type: 'timestamptz', name: 'updated_at' })
  updatedAt!: Date;
}
