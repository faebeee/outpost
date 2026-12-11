import { BadRequestException, PipeTransform } from '@nestjs/common';
import { LANGUAGE_CODE } from '../infrastructure/catalog';

/** A language code in a path ("de", "zh-Hans"): nothing else reaches the file system. */
export class LanguageCodePipe implements PipeTransform<string, string> {
  transform(value: string): string {
    if (typeof value !== 'string' || !LANGUAGE_CODE.test(value)) throw new BadRequestException('A language is a code like "de" or "zh-Hans".');
    if (value === 'en') throw new BadRequestException('English comes with every other language.');
    return value;
  }
}
