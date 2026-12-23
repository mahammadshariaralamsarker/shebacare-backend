import { Body, Controller, Get, Post, UseGuards } from '@nestjs/common';
import { Public } from '../auth/public.decorator';
import { RateLimitGuard } from '../auth/rate-limit.guard';
import { ContentService } from './content.service';
import { ContactDto, NewsletterDto, ValidateOfferDto } from './dto';

// Public routes (no token): home-page offers/notices, newsletter, contact.
@Public()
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
  @UseGuards(RateLimitGuard)
  @Post('newsletter') newsletter(@Body() dto: NewsletterDto) {
    return this.content.newsletter(dto);
  }
  @UseGuards(RateLimitGuard)
  @Post('contact') contact(@Body() dto: ContactDto) {
    return this.content.contact(dto);
  }
}
