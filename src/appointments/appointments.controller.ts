import { Body, Controller, Delete, Get, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { AppointmentsService } from './appointments.service';
import { CreateAppointmentDto, DoctorNoteDto, FollowupDto, UpdateStatusDto } from './dto';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import { CurrentUser } from '../auth/current-user.decorator';

// Every appointment route needs a logged-in user.
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('api/appointments')
export class AppointmentsController {
  constructor(private appointments: AppointmentsService) {}

  @Roles('PATIENT')
  @Post() create(@CurrentUser() user: any, @Body() dto: CreateAppointmentDto) {
    return this.appointments.create(user, dto);
  }

  // Declared before ':id' so "my" is not treated as an appointment id.
  @Get('my') findMine(@CurrentUser() user: any) { return this.appointments.findMine(user); }

  @Get(':id') findOne(@CurrentUser() user: any, @Param('id') id: string) {
    return this.appointments.findOne(user, id);
  }

  @Patch(':id/status') updateStatus(@CurrentUser() user: any, @Param('id') id: string, @Body() dto: UpdateStatusDto) {
    return this.appointments.updateStatus(user, id, dto.status);
  }

  @Roles('DOCTOR', 'ADMIN')
  @Patch(':id/note') updateNote(@CurrentUser() user: any, @Param('id') id: string, @Body() dto: DoctorNoteDto) {
    return this.appointments.updateDoctorNote(user, id, dto.note);
  }

  @Roles('DOCTOR', 'ADMIN')
  @Post(':id/followup') followup(@CurrentUser() user: any, @Param('id') id: string, @Body() dto: FollowupDto) {
    return this.appointments.sendFollowup(user, id, dto.kind);
  }

  @Delete(':id') remove(@CurrentUser() user: any, @Param('id') id: string) {
    return this.appointments.remove(user, id);
  }
}
