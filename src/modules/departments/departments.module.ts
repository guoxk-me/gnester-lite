import { Module } from '@nestjs/common';
import { DepartmentsService } from './departments.service.js';

@Module({
  providers: [DepartmentsService],
  exports: [DepartmentsService],
})
export class DepartmentsModule {}
