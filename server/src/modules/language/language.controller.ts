import { Body, Controller, Delete, Get, Param, ParseIntPipe, Post, Query } from '@nestjs/common';

import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { RequestUser } from '../../common/types/request-user';
import { TranslateDto } from './dto/translate.dto';
import { ListVocabularyQueryDto, ReviewVocabularyDto, SaveVocabularyDto } from './dto/vocabulary.dto';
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

  @Post('vocabulary')
  saveVocabulary(@CurrentUser() user: RequestUser, @Body() dto: SaveVocabularyDto) {
    return this.languageService.saveVocabulary(user.id, dto);
  }

  @Get('vocabulary')
  listVocabulary(@CurrentUser() user: RequestUser, @Query() query: ListVocabularyQueryDto) {
    return this.languageService.listVocabulary(user.id, query);
  }

  @Post('vocabulary/:id/review')
  reviewVocabulary(@CurrentUser() user: RequestUser, @Param('id', ParseIntPipe) id: number, @Body() dto: ReviewVocabularyDto) {
    return this.languageService.reviewVocabulary(user.id, id, dto);
  }

  @Delete('vocabulary/:id')
  deleteVocabulary(@CurrentUser() user: RequestUser, @Param('id', ParseIntPipe) id: number) {
    return this.languageService.deleteVocabulary(user.id, id);
  }
}
