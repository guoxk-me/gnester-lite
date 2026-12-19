import { Injectable, ParseUUIDPipe } from '@nestjs/common';
import { AppError } from './app-error.js';

@Injectable()
export class ParseUuidParamPipe extends ParseUUIDPipe {
  constructor() {
    super({
      exceptionFactory: () => AppError.validation('无效的资源标识'),
    });
  }
}
