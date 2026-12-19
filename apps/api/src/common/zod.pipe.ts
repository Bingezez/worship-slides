import { BadRequestException, type PipeTransform } from '@nestjs/common';
import type { z } from 'zod';

/** Валідація тіла / query zod-схемою зі спільного пакета. */
export class ZodPipe<S extends z.ZodType> implements PipeTransform<unknown, z.output<S>> {
  constructor(private readonly schema: S) {}

  transform(value: unknown): z.output<S> {
    const result = this.schema.safeParse(value);
    if (!result.success) {
      const issues = result.error.issues.map((i) => ({
        path: i.path.join('.'),
        message: i.message,
      }));
      throw new BadRequestException({
        message: issues[0]?.message ?? 'Некоректні дані',
        issues,
      });
    }
    return result.data;
  }
}
