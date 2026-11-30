import { Column, Entity, PrimaryColumn } from 'typeorm';

// AI modified: this entity validates migrations only inside disposable test databases.
@Entity('migration_probe')
export class MigrationProbe {
  @PrimaryColumn({ type: 'integer' })
  id!: number;

  @Column({
    name: 'created_at',
    type: 'timestamptz',
    default: () => 'CURRENT_TIMESTAMP',
  })
  createdAt!: Date;
}
