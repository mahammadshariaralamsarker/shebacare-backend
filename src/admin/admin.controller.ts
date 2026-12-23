import { Body, Controller, Delete, Get, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { AdminService } from './admin.service';
import {
  CreateNoticeDto, CreateOfferDto, SendFollowupsDto, UpdateBlockDto, UpdateDoctorFlagsDto,
  UpdateNoticeDto, UpdateOfferDto, UpdateRefundDto, UpdateRoleDto,
} from './dto';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import { CurrentUser } from '../auth/current-user.decorator';

// All /api/admin/* routes: valid token AND ADMIN role, or 403.
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN')
@Controller('api/admin')
export class AdminController {
  constructor(private admin: AdminService) {}

  @Get('stats') stats() { return this.admin.stats(); }
  @Get('users') users() { return this.admin.users(); }
  @Patch('users/:id/role') updateRole(@CurrentUser() user: any, @Param('id') id: string, @Body() dto: UpdateRoleDto) {
    return this.admin.updateRole(user, id, dto.role);
  }
  @Patch('users/:id/block') updateBlock(@CurrentUser() user: any, @Param('id') id: string, @Body() dto: UpdateBlockDto) {
    return this.admin.updateBlock(user, id, dto.isBlocked);
  }
  @Get('payments') payments() { return this.admin.payments(); }
  @Get('appointments') appointments() { return this.admin.appointments(); }

  @Get('ledger') ledger() { return this.admin.ledger(); }
  @Patch('appointments/:id/refund') updateRefund(@Param('id') id: string, @Body() dto: UpdateRefundDto) {
    return this.admin.updateRefund(id, dto.refundStatus);
  }

  @Get('offers') offers() { return this.admin.offers(); }
  @Post('offers') createOffer(@Body() dto: CreateOfferDto) { return this.admin.createOffer(dto); }
  @Patch('offers/:id') updateOffer(@Param('id') id: string, @Body() dto: UpdateOfferDto) {
    return this.admin.updateOffer(id, dto);
  }
  @Delete('offers/:id') deleteOffer(@Param('id') id: string) { return this.admin.deleteOffer(id); }

  @Get('notices') notices() { return this.admin.notices(); }
  @Post('notices') createNotice(@Body() dto: CreateNoticeDto) { return this.admin.createNotice(dto); }
  @Patch('notices/:id') updateNotice(@Param('id') id: string, @Body() dto: UpdateNoticeDto) {
    return this.admin.updateNotice(id, dto);
  }
  @Delete('notices/:id') deleteNotice(@Param('id') id: string) { return this.admin.deleteNotice(id); }

  // :id here is the DoctorProfile id (same id the public list returns).
  @Get('doctors') doctors() { return this.admin.doctors(); }
  @Patch('doctors/:id') updateDoctorFlags(@Param('id') id: string, @Body() dto: UpdateDoctorFlagsDto) {
    return this.admin.updateDoctorFlags(id, dto);
  }

  @Get('followups') followups() { return this.admin.followups(); }
  @Post('followups/send') sendFollowups(@Body() dto: SendFollowupsDto) {
    return this.admin.sendFollowups(dto.kind || 'upcoming');
  }
  @Get('newsletter') newsletter() { return this.admin.newsletter(); }
  @Get('contact-messages') contactMessages() { return this.admin.contactMessages(); }
  @Patch('contact-messages/:id/read') markContactRead(@Param('id') id: string) {
    return this.admin.markContactRead(id);
  }
}

// Separate controller: any logged-in role, numbers scoped to that role.
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('api/dashboard')
export class DashboardController {
  constructor(private admin: AdminService) {}

  @Get('stats') stats(@CurrentUser() user: any) { return this.admin.dashboardStats(user); }
}
