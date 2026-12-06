import { Body, Controller, Get, Post } from '@nestjs/common';

import { TranslateDto } from './dto/translate.dto';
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
}
