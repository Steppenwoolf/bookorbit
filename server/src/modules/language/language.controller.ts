import { Body, Controller, Delete, Get, Param, ParseIntPipe, Patch, Post, Query } from '@nestjs/common';

import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { RequestUser } from '../../common/types/request-user';
import { TranslateDto } from './dto/translate.dto';
import {
  CreateDeckDto,
  ImportVocabularyDto,
  ListVocabularyQueryDto,
  ReviewVocabularyDto,
  SaveVocabularyDto,
  StudyQueueQueryDto,
  UndoReviewQueryDto,
  UpdateDeckDto,
  UpdateVocabularySettingsDto,
} from './dto/vocabulary.dto';
import { LanguageService } from './language.service';

@Controller('language')
export class LanguageController {
  constructor(private readonly languageService: LanguageService) {}

  @Post('translate')
  translate(@Body() dto: TranslateDto) {
    return this.languageService.translate(dto);
  }

  @Get('health')
  health() {
    return this.languageService.health();
  }

  @Get('decks')
  listDecks(@CurrentUser() user: RequestUser, @Query('sourceLang') sourceLang?: string) {
    return this.languageService.listDecks(user.id, sourceLang);
  }

  @Post('decks')
  createDeck(@CurrentUser() user: RequestUser, @Body() dto: CreateDeckDto) {
    return this.languageService.createDeck(user.id, dto);
  }

  @Patch('decks/:id')
  updateDeck(@CurrentUser() user: RequestUser, @Param('id', ParseIntPipe) id: number, @Body() dto: UpdateDeckDto) {
    return this.languageService.updateDeck(user.id, id, dto);
  }

  @Delete('decks/:id')
  deleteDeck(@CurrentUser() user: RequestUser, @Param('id', ParseIntPipe) id: number) {
    return this.languageService.deleteDeck(user.id, id);
  }

  @Post('decks/:id/import')
  importDeckEntries(@CurrentUser() user: RequestUser, @Param('id', ParseIntPipe) id: number, @Body() dto: ImportVocabularyDto) {
    return this.languageService.importDeckEntries(user.id, id, dto);
  }

  @Post('vocabulary')
  saveVocabulary(@CurrentUser() user: RequestUser, @Body() dto: SaveVocabularyDto) {
    return this.languageService.saveVocabulary(user.id, dto);
  }

  @Get('vocabulary/study-queue')
  getStudyQueue(@CurrentUser() user: RequestUser, @Query() query: StudyQueueQueryDto) {
    return this.languageService.getStudyQueue(user.id, query);
  }

  @Get('vocabulary/settings')
  getVocabularySettings(@CurrentUser() user: RequestUser) {
    return this.languageService.getVocabularySettings(user.id);
  }

  @Patch('vocabulary/settings')
  updateVocabularySettings(@CurrentUser() user: RequestUser, @Body() dto: UpdateVocabularySettingsDto) {
    return this.languageService.updateVocabularySettings(user.id, dto);
  }

  @Post('vocabulary/reviews/:logId/undo')
  undoReview(@CurrentUser() user: RequestUser, @Param('logId', ParseIntPipe) logId: number, @Query() query: UndoReviewQueryDto) {
    return this.languageService.undoReview(user.id, logId, query);
  }

  @Get('vocabulary')
  listVocabulary(@CurrentUser() user: RequestUser, @Query() query: ListVocabularyQueryDto) {
    return this.languageService.listVocabulary(user.id, query);
  }

  @Post('vocabulary/:id/review')
  reviewVocabulary(@CurrentUser() user: RequestUser, @Param('id', ParseIntPipe) id: number, @Body() dto: ReviewVocabularyDto) {
    return this.languageService.reviewVocabulary(user.id, id, dto);
  }

  @Post('vocabulary/:id/enrich')
  enrichVocabulary(@CurrentUser() user: RequestUser, @Param('id', ParseIntPipe) id: number) {
    return this.languageService.enrichVocabulary(user.id, id);
  }

  @Delete('vocabulary/:id')
  deleteVocabulary(@CurrentUser() user: RequestUser, @Param('id', ParseIntPipe) id: number) {
    return this.languageService.deleteVocabulary(user.id, id);
  }

  @Get('studio-profiles')
  getStudioProfiles() {
    return this.languageService.getStudioProfiles();
  }

  @Post('books/:fileId/send-to-studio')
  sendToStudio(@Param('fileId', ParseIntPipe) fileId: number, @Body() body: Record<string, unknown>) {
    return this.languageService.sendToStudio(fileId, body);
  }
}
