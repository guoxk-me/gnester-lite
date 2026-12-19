import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { StoredFileEntity } from './stored-file.entity.js';
import { FilesService } from './files.service.js';

@Module({
  imports: [TypeOrmModule.forFeature([StoredFileEntity])],
  providers: [FilesService],
  exports: [FilesService],
})
export class FilesDataModule {}
