import { ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CreateDoctorDto, UpdateDoctorDto } from './dto';

const doctorInclude = { user: { select: { id: true, name: true, email: true } } };

@Injectable()
export class DoctorsService {
  constructor(private prisma: PrismaService) {}

  // Main listing: search + filter + sort + pagination, all on the server.
  // Doing it in SQL means the client only downloads one page, not every doctor.
  async findAll(query: any) {
    const page = Math.max(1, parseInt(query.page) || 1);
    const limit = Math.min(50, Math.max(1, parseInt(query.limit) || 9));
    const search = (query.search || '').trim();
    const specialty = (query.specialty || '').trim();

    // Public list shows admin-approved profiles only.
    const where: any = { isApproved: true };
    if (specialty) where.specialty = { equals: specialty, mode: 'insensitive' };
    if (search) {
      where.OR = [
        { specialty: { contains: search, mode: 'insensitive' } },
        { bio: { contains: search, mode: 'insensitive' } },
        { location: { contains: search, mode: 'insensitive' } },
        { user: { name: { contains: search, mode: 'insensitive' } } },
      ];
    }

    const sortBy: any =
      query.sort === 'fee_asc' ? { fee: 'asc' } :
      query.sort === 'fee_desc' ? { fee: 'desc' } :
      query.sort === 'experience' ? { experience: 'desc' } :
      { createdAt: 'desc' };
    // Featured doctors always come first, then the requested sort.
    const orderBy: any = [{ isFeatured: 'desc' }, sortBy];

    const [data, total] = await Promise.all([
      this.prisma.doctorProfile.findMany({
        where, orderBy, include: doctorInclude,
        skip: (page - 1) * limit, take: limit,
      }),
      this.prisma.doctorProfile.count({ where }),
    ]);

    return { data, meta: { page, limit, total, totalPages: Math.ceil(total / limit) } };
  }

  async findOne(id: string) {
    const doctor = await this.prisma.doctorProfile.findUnique({ where: { id }, include: doctorInclude });
    if (!doctor) throw new NotFoundException('Doctor not found');
    return doctor;
  }

  async create(user: any, dto: CreateDoctorDto) {
    // Ownership rule: a doctor creates only their own profile.
    // An admin may create a profile for a specific userId.
    const targetUserId = user.role === 'ADMIN' && dto.userId ? dto.userId : user.id;
    const target = await this.prisma.user.findUnique({ where: { id: targetUserId } });
    if (!target) throw new NotFoundException('User not found');
    const existing = await this.prisma.doctorProfile.findUnique({ where: { userId: targetUserId } });
    if (existing) throw new ConflictException('Doctor profile already exists for this user');

    const { userId, ...profile } = dto;
    const created = await this.prisma.doctorProfile.create({
      data: { userId: targetUserId, ...profile }, include: doctorInclude,
    });
    // If admin created it for a patient account, promote that account to DOCTOR.
    if (target.role === 'PATIENT') {
      await this.prisma.user.update({ where: { id: targetUserId }, data: { role: 'DOCTOR' } });
    }
    return created;
  }

  // Shared ownership check for update/delete.
  private async getOwned(user: any, id: string) {
    const doctor = await this.findOne(id);
    if (user.role !== 'ADMIN' && doctor.userId !== user.id) {
      throw new ForbiddenException('You can only manage your own doctor profile');
    }
    return doctor;
  }

  async update(user: any, id: string, dto: UpdateDoctorDto) {
    await this.getOwned(user, id);
    return this.prisma.doctorProfile.update({ where: { id }, data: dto, include: doctorInclude });
  }

  async remove(user: any, id: string) {
    await this.getOwned(user, id);
    await this.prisma.doctorProfile.delete({ where: { id } });
    return { message: 'Doctor profile deleted' };
  }
}
