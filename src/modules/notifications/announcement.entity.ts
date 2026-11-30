import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
} from 'typeorm';
import type { AnnouncementTargetScope } from './notifications.types.js';

@Entity({ name: 'announcements' })
export class AnnouncementEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'varchar', length: 120 })
  title!: string;

  @Column({ type: 'text' })
  content!: string;

  @Column({ type: 'varchar', length: 64, default: 'announcement' })
  category!: string;

  @Column({ name: 'target_scope', type: 'varchar', length: 24, default: 'all' })
  targetScope!: AnnouncementTargetScope;

  @Column({ name: 'target_ids', type: 'jsonb', default: () => "'[]'::jsonb" })
  targetIds!: string[];

  @Column({ name: 'link_url', type: 'varchar', length: 255, nullable: true })
  linkUrl!: string | null;

  @Column({ name: 'sender_id', type: 'uuid', nullable: true })
  senderId!: string | null;

  @Column({
    name: 'sender_name',
    type: 'varchar',
    length: 64,
    default: 'System',
  })
  senderName!: string;

  @Column({ name: 'recipient_count', type: 'integer', default: 0 })
  recipientCount!: number;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
}
