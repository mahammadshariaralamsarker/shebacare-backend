import { Body, Controller, Delete, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { DoctorsService } from './doctors.service';
import { CreateDoctorDto, UpdateDoctorDto } from './dto';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import { Public } from '../auth/public.decorator';
import { CurrentUser } from '../auth/current-user.decorator';

@Controller('api/doctors')
export class DoctorsController {
  constructor(private doctors: DoctorsService) {}

  // Public browsing: anyone can search doctors before logging in.
  @Public()
  @Get() findAll(@Query() query: any) { return this.doctors.findAll(query); }
  @Public()
  @Get(':id') findOne(@Param('id') id: string) { return this.doctors.findOne(id); }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('DOCTOR', 'ADMIN')
  @Post() create(@CurrentUser() user: any, @Body() dto: CreateDoctorDto) {
    return this.doctors.create(user, dto);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('DOCTOR', 'ADMIN')
  @Patch(':id') update(@CurrentUser() user: any, @Param('id') id: string, @Body() dto: UpdateDoctorDto) {
    return this.doctors.update(user, id, dto);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('DOCTOR', 'ADMIN')
  @Delete(':id') remove(@CurrentUser() user: any, @Param('id') id: string) {
    return this.doctors.remove(user, id);
  }
}
