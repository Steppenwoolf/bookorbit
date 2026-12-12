import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import type { VocabularyCardState } from '../../../db/schema/language';

export const SRS_GRADES = ['again', 'hard', 'good', 'easy'] as const;
export type SrsGrade = (typeof SRS_GRADES)[number];

export const CARD_STATES: readonly VocabularyCardState[] = ['new', 'learning', 'review', 'relearning'] as const;

export const DECK_KINDS = ['custom', 'thematic'] as const;
export type DeckKind = (typeof DECK_KINDS)[number];

export class CreateDeckDto {
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  name!: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;

  @IsOptional()
  @IsIn(DECK_KINDS)
  kind?: DeckKind = 'custom';

  @IsOptional()
  @IsString()
  @MaxLength(16)
  sourceLang?: string = 'de';

  @IsOptional()
  @IsString()
  @MaxLength(16)
  targetLang?: string = 'uk';
}

export class UpdateDeckDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;

  @IsOptional()
  @IsIn(DECK_KINDS)
  kind?: DeckKind;
}

export class ImportVocabularyItemDto {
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
}

export class ImportVocabularyDto {
  @IsOptional()
  @IsString()
  @MaxLength(500_000)
  rawText?: string;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ImportVocabularyItemDto)
  items?: ImportVocabularyItemDto[];
}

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

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  deckId?: number;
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
  @Type(() => Number)
  @IsInt()
  @Min(1)
  deckId?: number;

  @IsOptional()
  @IsString()
  @MaxLength(16)
  sourceLang?: string;

  @IsOptional()
  @IsIn(CARD_STATES)
  state?: VocabularyCardState;

  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true' || value === '1')
  @IsBoolean()
  includeSuspended?: boolean;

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

export class StudyQueueQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  deckId?: number;

  @IsOptional()
  @IsString()
  @MaxLength(16)
  sourceLang?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  bookId?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(100)
  extraNew?: number;
}

export class ReviewVocabularyDto {
  @IsIn(SRS_GRADES)
  grade!: SrsGrade;

  @IsOptional()
  @IsUUID()
  clientReviewId?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  expectedVersion?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(3_600_000)
  durationMs?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  deckId?: number;

  @IsOptional()
  @IsString()
  @MaxLength(16)
  sourceLang?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  bookId?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(100)
  extraNew?: number;
}

export class UndoReviewQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  deckId?: number;

  @IsOptional()
  @IsString()
  @MaxLength(16)
  sourceLang?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  bookId?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(100)
  extraNew?: number;
}

export class UpdateVocabularySettingsDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(200)
  newCardsPerDay?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(1000)
  maxReviewsPerDay?: number;

  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(5)
  @IsInt({ each: true })
  @Min(1, { each: true })
  @Max(1440, { each: true })
  learningStepsMinutes?: number[];

  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(5)
  @IsInt({ each: true })
  @Min(1, { each: true })
  @Max(1440, { each: true })
  relearningStepsMinutes?: number[];

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(120)
  learnAheadMinutes?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(23)
  dayRolloverHour?: number;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  timezone?: string;
}
