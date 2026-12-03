import {
  type ArgumentMetadata,
  Injectable,
  Optional,
  type PipeTransform,
  StandardSchemaValidationPipe,
  type StandardSchemaValidationPipeOptions,
} from '@nestjs/common';
import { AppError } from './app-error.js';
import { ERROR_CODES } from './error-codes.js';

type ValidationSchema = NonNullable<ArgumentMetadata['schema']>;
type ValidationIssues = Parameters<
  NonNullable<StandardSchemaValidationPipeOptions['exceptionFactory']>
>[0];

const DEFAULT_VALIDATION_MESSAGE = '请求参数校验未通过';
const schemaMessages = new WeakMap<ValidationSchema, string>();

export function withValidationMessage<T extends ValidationSchema>(
  schema: T,
  message: string,
): T {
  schemaMessages.set(schema, message);
  return schema;
}

export function buildValidationAppError(
  issues: ValidationIssues,
  customMessage?: string,
): AppError {
  const fieldErrors: Record<string, string> = {};
  for (const issue of issues) {
    const first = issue.path?.[0];
    const key =
      first && typeof first === 'object' && 'key' in first
        ? String(first.key)
        : first !== undefined
          ? String(first)
          : '';
    if (key && !fieldErrors[key]) {
      fieldErrors[key] = issue.message;
    }
  }
  const hasFields = Object.keys(fieldErrors).length > 0;
  const fallbackMessage =
    !customMessage && issues.length === 1 && issues[0]?.message
      ? issues[0].message
      : DEFAULT_VALIDATION_MESSAGE;
  return new AppError({
    status: 400,
    code: ERROR_CODES.VALIDATION_FAILED,
    message: customMessage ?? fallbackMessage,
    ...(hasFields ? { fieldErrors } : {}),
  });
}

@Injectable()
export class AppSchemaValidationPipe extends StandardSchemaValidationPipe {
  constructor(@Optional() private readonly boundSchema?: ValidationSchema) {
    super({
      transform: true,
      exceptionFactory: (issues) => buildValidationAppError(issues),
    });
  }

  override async transform<T = unknown>(
    value: T,
    metadata: ArgumentMetadata,
  ): Promise<T> {
    const schema = this.boundSchema ?? metadata.schema;
    try {
      return await super.transform(value, { ...metadata, schema });
    } catch (error) {
      if (
        error instanceof AppError &&
        error.code === ERROR_CODES.VALIDATION_FAILED &&
        schema
      ) {
        const customMessage = schemaMessages.get(schema);
        if (customMessage) {
          throw new AppError({
            status: error.getStatus(),
            code: error.code,
            message: customMessage,
            fieldErrors: error.fieldErrors,
          });
        }
      }
      throw error;
    }
  }
}

/**
 * Binds a Standard Schema to a route parameter via NestJS 12's
 * StandardSchemaValidationPipe while preserving explicit @ApiBody() DTOs.
 */
export function schemaPipe(schema: ValidationSchema): PipeTransform {
  return new AppSchemaValidationPipe(schema);
}
