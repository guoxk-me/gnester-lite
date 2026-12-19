import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { SystemSettingEntity } from './system-setting.entity.js';
import { SettingsService } from './settings.service.js';

@Module({
  imports: [TypeOrmModule.forFeature([SystemSettingEntity])],
  providers: [SettingsService],
  exports: [SettingsService],
})
export class SettingsDataModule {}
