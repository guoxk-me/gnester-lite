import { ApiOperation, ApiOkResponse } from '@nestjs/swagger';
import { Controller, Get } from '@nestjs/common';
import { AppService } from './app.service.js';
import { Public } from './common/auth-decorators.js';

@Controller()
export class AppController {
  constructor(private readonly appService: AppService) {}

  @Public()
  @ApiOperation({ security: [] })
  @ApiOkResponse({ content: { 'text/html': { schema: { type: 'string' } } } })
  @Get()
  getHello(): string {
    return this.appService.getHello();
  }
}
