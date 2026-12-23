import { Controller, Get } from '@nestjs/common';
import { Public } from './auth/public.decorator';

// Simple health check so deployment platforms / reviewers can ping the API.
@Public()
@Controller()
export class AppController {
  @Get('health')
  health() {
    return { status: 'ok', service: 'sheba-doctor-appointment-backend', timestamp: new Date().toISOString() };
  }
}
