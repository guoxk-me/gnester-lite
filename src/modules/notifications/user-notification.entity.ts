import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
} from 'typeorm';

@Entity({ name: 'user_notifications' })
@Index('IDX_user_notifications_user_read_created', [
  'userId',
  'isRead',
  'createdAt',
])
@Index('IDX_user_notifications_announcement_id', ['announcementId'])
export class UserNotificationEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'user_id', type: 'uuid' })
  userId!: string;

  @Column({ name: 'announcement_id', type: 'uuid', nullable: true })
  announcementId!: string | null;

  @Column({ type: 'varchar', length: 64, default: 'announcement' })
  category!: string;

  @Column({ type: 'varchar', length: 120 })
  title!: string;

  @Column({ type: 'text' })
  content!: string;

  @Column({ name: 'link_url', type: 'varchar', length: 255, nullable: true })
  linkUrl!: string | null;

  @Column({
    name: 'sender_name',
    type: 'varchar',
    length: 64,
    default: 'System',
  })
  senderName!: string;

  @Column({ name: 'is_read', type: 'boolean', default: false })
  isRead!: boolean;

  @Column({ name: 'read_at', type: 'timestamptz', nullable: true })
  readAt!: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
}
