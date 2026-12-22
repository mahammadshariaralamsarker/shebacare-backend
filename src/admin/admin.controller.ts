import { Body, Controller, Get, Param, Patch, UseGuards } from '@nestjs/common';
import { AdminService } from './admin.service';
import { UpdateBlockDto, UpdateRoleDto } from './dto';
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
}

// Separate controller: any logged-in role, numbers scoped to that role.
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('api/dashboard')
export class DashboardController {
  constructor(private admin: AdminService) {}

  @Get('stats') stats(@CurrentUser() user: any) { return this.admin.dashboardStats(user); }
}
