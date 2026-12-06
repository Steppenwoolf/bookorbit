import { IsIn, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

export const TRANSLATE_MODES = ['auto', 'fast', 'deep'] as const;
export type TranslateMode = (typeof TRANSLATE_MODES)[number];

export class TranslateDto {
  @IsString()
  @MinLength(1)
  @MaxLength(20000)
  text!: string;

  @IsOptional()
  @IsString()
  @MaxLength(20000)
  context?: string;

  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(16)
  from?: string = 'auto';

  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(16)
  to?: string = 'uk';

  @IsOptional()
  @IsIn(TRANSLATE_MODES)
  mode?: TranslateMode = 'auto';
}
