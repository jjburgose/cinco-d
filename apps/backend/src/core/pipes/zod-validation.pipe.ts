import { HttpStatus } from '@nestjs/common';
import type { z } from 'zod';
import { ErrorCode } from '@cincod/shared-types';
import { DomainException } from '../exceptions/domain.exception';

export function parseWithZod<TSchema extends z.ZodTypeAny>(
  schema: TSchema,
  input: unknown,
): z.output<TSchema> {
  const result = schema.safeParse(input);
  if (!result.success) {
    throw new DomainException(
      ErrorCode.VALIDATION_ERROR,
      'Los datos enviados no cumplen las reglas de validación.',
      HttpStatus.BAD_REQUEST,
      result.error.issues.map((issue) => ({
        field: issue.path.join('.') || undefined,
        message: issue.message,
      })),
    );
  }
  return result.data as z.output<TSchema>;
}
