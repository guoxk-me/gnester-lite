import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { type Repository__IN_IMPORT__ } from 'typeorm';
import { ERROR_CODES } from '../../common/error-codes.js';
import { AppError } from '../../common/app-error.js';
import { __MODEL__Entity } from './__NAME__.entity.js';
import type { Pagination } from '../../common/pagination.js';
__ESCAPE_IMPORT__

// AI modified: derive writable columns from the entity without depending on HTTP schemas.
type RecordFields = Pick<__MODEL__Entity, __EDITABLE_KEYS__>;
type ListQuery = Pagination__FILTER_FIELDS__;

@Injectable()
export class __MODEL__Service {
  constructor(
    @InjectRepository(__MODEL__Entity)
    private readonly repository: Repository<__MODEL__Entity>,
  ) {}
__SCOPE_WHERE__
  async list(query: ListQuery__SCOPE_PARAM__) {
    const [records, total] = await this.repository.findAndCount({__LIST_WHERE__
      order: { id: 'ASC' },
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
    });
    return { records, total };
  }
  async get(id: string__SCOPE_PARAM__) {
    const record = await this.repository.findOneBy(__RECORD_WHERE__);
    if (!record)
      throw new AppError({
        status: 404,
        code: ERROR_CODES.RECORD_NOT_FOUND,
        message: '记录不存在',
      });
    return record;
  }
  create(input: Omit<__MODEL__Entity, 'id'>) {
    return this.repository.save(this.repository.create(input));
  }
  async update(id: string, input: Partial<RecordFields>__SCOPE_PARAM__) {
    const result = await this.repository.update(__RECORD_WHERE__, input);
    if (!result.affected)
      throw new AppError({
        status: 404,
        code: ERROR_CODES.RECORD_NOT_FOUND,
        message: '记录不存在',
      });
    return this.get(id__SCOPE_ARG__);
  }
  async remove(id: string__SCOPE_PARAM__) {
    const result = await this.repository.delete(__RECORD_WHERE__);
    if (!result.affected)
      throw new AppError({
        status: 404,
        code: ERROR_CODES.RECORD_NOT_FOUND,
        message: '记录不存在',
      });
    return { deleted: true };
  }
}
