import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { RoleEntity } from './role.entity.js';
import { AccessService } from './access.service.js';

@Module({
  imports: [TypeOrmModule.forFeature([RoleEntity])],
  providers: [AccessService],
  exports: [AccessService],
})
export class AccessModule {}
