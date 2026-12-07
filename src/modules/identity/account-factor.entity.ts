import { Column, Entity, PrimaryColumn } from 'typeorm';

// AI modified: keep authentication material outside ordinary user projections and updates.
@Entity({ name: 'account_factors' })
export class AccountFactor {
  @PrimaryColumn({ name: 'user_id', type: 'uuid' })
  userId!: string;

  @Column({ name: 'totp_secret', type: 'text', nullable: true })
  totpSecret!: string | null;

  @Column({ name: 'last_step', type: 'integer', default: -1 })
  lastStep!: number;

  @Column({
    name: 'recovery_hash',
    type: 'varchar',
    length: 64,
    nullable: true,
  })
  recoveryHash!: string | null;
}
