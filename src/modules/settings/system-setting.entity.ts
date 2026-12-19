import { Column, Entity, PrimaryColumn, UpdateDateColumn } from 'typeorm';
@Entity({ name: 'system_settings' })
export class SystemSettingEntity {
  @PrimaryColumn({ type: 'varchar', length: 100 }) key!: string;
  @Column({ type: 'varchar', length: 50 }) group!: string;
  @Column({ type: 'jsonb', name: 'value_json' }) valueJson!: unknown;
  @Column({ type: 'boolean', name: 'is_public', default: false })
  isPublic!: boolean;
  // AI modified: keep the URL's ownership out of the public settings JSON.
  @Column({ type: 'boolean', name: 'is_external_logo', default: false })
  isExternalLogo!: boolean;
  @Column({ type: 'uuid', name: 'updated_by', nullable: true }) updatedBy!:
    string | null;
  @UpdateDateColumn({ type: 'timestamptz', name: 'updated_at' })
  updatedAt!: Date;
}
