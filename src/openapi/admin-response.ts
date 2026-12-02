import { applyDecorators, type Type } from '@nestjs/common';
import { ApiExtraModels, ApiResponse, getSchemaPath } from '@nestjs/swagger';
import type { ApiResponseSchemaHost } from '@nestjs/swagger';
type SchemaObject = ApiResponseSchemaHost['schema'];

// AI modified: document the shared data envelope and pagination once for every controller.
export function ApiData(
  model: Type | SchemaObject,
  status = 200,
  shape?: 'page' | 'array',
) {
  const data: SchemaObject =
    typeof model === 'function' ? { $ref: getSchemaPath(model) } : model;
  const records: SchemaObject = { type: 'array', items: data };
  const page: SchemaObject = {
    type: 'object',
    required: ['total', 'records'],
    properties: { records, total: { type: 'integer' } },
  };
  return applyDecorators(
    ...(typeof model === 'function' ? [ApiExtraModels(model)] : []),
    ApiResponse({
      status,
      schema: {
        type: 'object',
        required: ['data'],
        properties: {
          data: shape === 'page' ? page : shape === 'array' ? records : data,
        },
      },
    }),
  );
}
