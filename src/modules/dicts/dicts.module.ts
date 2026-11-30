import { Module } from '@nestjs/common';
import { DictsService } from './dicts.service.js';

@Module({
  providers: [DictsService],
  exports: [DictsService],
})
export class DictsModule {}
