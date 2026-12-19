import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ILike, type Repository } from 'typeorm';
import { AppError } from '../../src/common/app-error.js';
import { ERROR_CODES } from '../../src/common/error-codes.js';
import type { Page, Pagination } from '../../src/common/pagination.js';
import { escapeLikePattern } from '../../src/common/request-parsers.js';
import { ProjectEntity } from './projects.entity.js';

type ProjectFields = Pick<ProjectEntity, 'title' | 'enabled'>;

function missingProject() {
  return new AppError({
    status: 404,
    code: ERROR_CODES.RECORD_NOT_FOUND,
    message: '记录不存在',
  });
}

@Injectable()
export class ProjectsService {
  constructor(
    @InjectRepository(ProjectEntity)
    private readonly repository: Repository<ProjectEntity>,
  ) {}

  async list(
    query: Pagination & { keyword?: string },
  ): Promise<Page<ProjectEntity>> {
    const keyword = query.keyword?.trim();
    const [records, total] = await this.repository.findAndCount({
      where: keyword
        ? { title: ILike('%' + escapeLikePattern(keyword) + '%') }
        : {},
      order: { id: 'ASC' },
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
    });
    return { records, total };
  }

  async get(id: string) {
    const storedProject = await this.repository.findOneBy({ id });
    if (!storedProject) throw missingProject();
    return storedProject;
  }

  create(input: ProjectFields) {
    return this.repository.save(this.repository.create(input));
  }

  async update(id: string, changes: Partial<ProjectFields>) {
    const updated = await this.repository.update({ id }, changes);
    if (!updated.affected) throw missingProject();
    return this.get(id);
  }

  async remove(id: string) {
    const deleted = await this.repository.delete({ id });
    if (!deleted.affected) throw missingProject();
    return { deleted: true };
  }
}
