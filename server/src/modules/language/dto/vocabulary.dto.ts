import { Transform, Type } from 'class-transformer';
import { IsBoolean, IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min, MinLength } from 'class-validator';

export const SRS_GRADES = ['again', 'hard', 'good', 'easy'] as const;
export type SrsGrade = (typeof SRS_GRADES)[number];

export class SaveVocabularyDto {
  @IsString()
  @MinLength(1)
  @MaxLength(500)
  word!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(2000)
  translation!: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  lemma?: string;

  @IsOptional()
  @IsString()
  @MaxLength(8)
  article?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  plural?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  grammarNote?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  context?: string;

  @IsOptional()
  @IsString()
  @MaxLength(16)
  sourceLang?: string = 'de';

  @IsOptional()
  @IsString()
  @MaxLength(16)
  targetLang?: string = 'uk';

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  bookId?: number;
}

export class ListVocabularyQueryDto {
  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true' || value === '1')
  @IsBoolean()
  dueOnly?: boolean;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  bookId?: number;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  search?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(200)
  limit?: number = 50;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  offset?: number = 0;
}

export class ReviewVocabularyDto {
  @IsIn(SRS_GRADES)
  grade!: SrsGrade;
}
