import { Module } from '@nestjs/common';
import { IdentityModule } from '../identity/identity.module.js';
import { AuthController } from './auth.controller.js';

@Module({
  imports: [IdentityModule],
  controllers: [AuthController],
})
export class AuthModule {}
