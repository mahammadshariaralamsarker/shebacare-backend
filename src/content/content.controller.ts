import { Body, Controller, Get, Post } from '@nestjs/common';
import { ContentService } from './content.service';
import { ContactDto, NewsletterDto, ValidateOfferDto } from './dto';

// Public routes (no token): home-page offers/notices, newsletter, contact.
@Controller('api')
export class ContentController {
  constructor(private content: ContentService) {}

  @Get('offers') offers() { return this.content.offers(); }
  @Get('notices') notices() { return this.content.notices(); }
  @Get('stats') stats() { return this.content.stats(); }
  @Get('specialties') specialties() { return this.content.specialties(); }
  @Post('offers/validate') validateOffer(@Body() dto: ValidateOfferDto) {
    return this.content.validateOffer(dto);
  }
  @Post('newsletter') newsletter(@Body() dto: NewsletterDto) {
    return this.content.newsletter(dto);
  }
  @Post('contact') contact(@Body() dto: ContactDto) {
    return this.content.contact(dto);
  }
}
