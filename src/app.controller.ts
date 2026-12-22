import { Controller, Get } from '@nestjs/common';

// Simple health check so deployment platforms / reviewers can ping the API.
@Controller()
export class AppController {
  @Get('health')
  health() {
    return { status: 'ok', service: 'sheba-doctor-appointment-backend', timestamp: new Date().toISOString() };
  }
}
