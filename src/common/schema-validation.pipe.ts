import {
  type ArgumentMetadata,
  Injectable,
  Optional,
  type PipeTransform,
  StandardSchemaValidationPipe,
  type StandardSchemaValidationPipeOptions,
} from '@nestjs/common';
import { AppError } from './app-error.js';
import { FieldValidator } from './request-parsers.js';
import { ERROR_CODES } from './error-codes.js';

type ValidationSchema = NonNullable<ArgumentMetadata['schema']>;
type ValidationIssues = Parameters<
  NonNullable<StandardSchemaValidationPipeOptions['exceptionFactory']>
>[0];

const DEFAULT_VALIDATION_MESSAGE = '请求参数校验未通过';
// AI modified: a field summary can preserve a separate error for an invalid request body.
type ValidationMessage = string | ((error: AppError) => string);
const schemaMessages = new WeakMap<ValidationSchema, ValidationMessage>();

export function withValidationMessage<T extends ValidationSchema>(
  schema: T,
  message: ValidationMessage,
): T {
  schemaMessages.set(schema, message);
  return schema;
}

function requestValidationError(issues: ValidationIssues): AppError {
  const fields = new FieldValidator();
  for (const issue of issues) {
    const first = issue.path?.[0];
    const key =
      first && typeof first === 'object' && 'key' in first
        ? String(first.key)
        : first !== undefined
          ? String(first)
          : '';
    if (key && !Object.hasOwn(fields.errors, key)) {
      fields.errors[key] = issue.message;
    }
  }
  const fallbackMessage =
    issues.length === 1 && issues[0]?.message
      ? issues[0].message
      : DEFAULT_VALIDATION_MESSAGE;
  return AppError.validation(fallbackMessage, fields.errors);
}

@Injectable()
export class AppSchemaValidationPipe extends StandardSchemaValidationPipe {
  constructor(@Optional() private readonly boundSchema?: ValidationSchema) {
    super({
      transform: true,
      exceptionFactory: requestValidationError,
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
        error.getStatus() === 400 &&
        error.code === ERROR_CODES.VALIDATION_FAILED &&
        schema
      ) {
        const customMessage = schemaMessages.get(schema);
        if (customMessage) {
          throw AppError.validation(
            typeof customMessage === 'string'
              ? customMessage
              : customMessage(error),
            error.fieldErrors,
          );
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
// AI modified: scoped updates run this pipe after the visibility check and use the inferred output.
export function schemaPipe<Schema extends ValidationSchema>(
  schema: Schema,
): PipeTransform<
  unknown,
  Promise<NonNullable<Schema['~standard']['types']>['output']>
> {
  return new AppSchemaValidationPipe(schema);
}
