import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AiController } from './ai.controller.js';
import {
  AiConversation,
  AiMessage,
  AiRun,
  AiRunStep,
  AiUsageDaily,
} from './ai.entity.js';
import { AiGatewayService } from './ai-gateway.service.js';
import { AiSummaryService } from './ai-summary.service.js';
import { AiHistoryService } from './ai-history.service.js';
import { ChatProvider } from './providers/chat-provider.js';
import { AiSdkProvider } from './providers/ai-sdk.provider.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      AiConversation,
      AiMessage,
      AiRun,
      AiRunStep,
      AiUsageDaily,
    ]),
  ],
  controllers: [AiController],
  providers: [
    AiHistoryService,
    AiGatewayService,
    AiSummaryService,
    { provide: ChatProvider, useClass: AiSdkProvider },
  ],
})
export class AiModule {}
