import {
  Injectable,
  NotFoundException,
  ConflictException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { processAndSaveLogo } from '../common/utils/image.util';
import * as path from 'path';
import * as fs from 'fs';
import { SchedulePlanningMode } from '@prisma/client';

const UPLOAD_DIR = process.env.UPLOAD_DIR || './uploads';

@Injectable()
export class HospitalsService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * ASSISTANT_ADMIN uchun ruxsat etilgan shifoxona ID'lari.
   * Odiljon so'rovi (2026-09-19): "Assistant admin faqat o'ziga biriktirilgan
   * korxona/poliklinikalarni ko'rishi tahrirlashi kerak".
   *
   * - SUPER_ADMIN (va boshqa rollar) — null qaytaradi (cheklovsiz).
   * - ASSISTANT_ADMIN, kamida 1 ta biriktirilgan shifoxonasi bo'lsa —
   *   faqat o'sha ID'lar massivi.
   * - ASSISTANT_ADMIN, hali bironta ham biriktirilmagan bo'lsa — bo'sh
   *   massiv (hech qaysi muassasa ko'rinmaydi).
   */
  async resolveAllowedHospitalIds(
    role: string,
    userId: string,
  ): Promise<string[] | null> {
    if (role !== 'ASSISTANT_ADMIN') return null;
    // Bloklangan muassasa yordamchi adminga ham ko'rinmaydi.
    const rows = await this.prisma.hospitalAssistant.findMany({
      where: { userId, hospital: { isBlocked: false } },
      select: { hospitalId: true },
    });
    if (rows.length === 0) return [];
    return rows.map((r) => r.hospitalId);
  }

  async findAll(allowedHospitalIds?: string[] | null) {
    const hospitals = await this.prisma.hospital.findMany({
      where: allowedHospitalIds
        ? { id: { in: allowedHospitalIds } }
        : undefined,
      include: {
        _count: {
          select: {
            employees: true,
            departments: true,
            users: true,
            telegramSubs: { where: { isActive: true } },
          },
        },
        // Direktor user (DIRECTOR roli bilan)
        users: {
          where: { role: 'DIRECTOR' },
          select: {
            id: true,
            username: true,
            employee: { select: { fullName: true, phone: true } },
          },
          take: 1,
        },
      },
      orderBy: { name: 'asc' },
    });

    return hospitals.map((h) => {
      const dirUser = h.users?.[0] ?? null;
      const directorName =
        dirUser?.employee?.fullName ?? dirUser?.username ?? null;
      const directorPhone = dirUser?.employee?.phone ?? null;

      return {
        ...h,
        directorId: dirUser?.id ?? null,
        directorUsername: dirUser?.username ?? null,
        directorName,
        directorPhone,
        directorHasPhone: !!directorPhone,
        telegramLinked: (h._count?.telegramSubs ?? 0) > 0,
        users: undefined,
      };
    });
  }

  async findOne(id: string) {
    const h = await this.prisma.hospital.findUnique({
      where: { id },
      include: {
        departments: { orderBy: { name: 'asc' } },
        _count: { select: { employees: true, users: true } },
      },
    });
    if (!h) throw new NotFoundException("Tug'ruq xona topilmadi");
    return h;
  }

  async create(data: {
    name: string;
    code: string;
    address?: string;
    phone?: string;
  }) {
    const exists = await this.prisma.hospital.findUnique({
      where: { code: data.code },
    });
    if (exists)
      throw new ConflictException(
        "Bu kod bilan tug'ruq xona allaqachon mavjud",
      );
    // Faqat ruxsat etilgan maydonlar (body DTO'siz keladi — isBlocked,
    // billing maydonlari va h.k. shu yo'l bilan yozilmasin)
    return this.prisma.hospital.create({
      data: {
        name: data.name,
        code: data.code,
        address: data.address,
        phone: data.phone,
      },
    });
  }

  async update(
    id: string,
    data: {
      name?: string;
      address?: string;
      phone?: string;
      isActive?: boolean;
      gpsLat?: number;
      gpsLng?: number;
      gpsRadius?: number;
      logoUrl?: string;
    },
  ) {
    await this.findOne(id);
    const allowed = [
      'name',
      'address',
      'phone',
      'isActive',
      'gpsLat',
      'gpsLng',
      'gpsRadius',
      'logoUrl',
    ] as const;
    const patch: Record<string, unknown> = {};
    for (const k of allowed) {
      if (data[k] !== undefined) patch[k] = data[k];
    }
    return this.prisma.hospital.update({ where: { id }, data: patch });
  }

  async setSchedulePlanningMode(id: string, mode: SchedulePlanningMode) {
    await this.findOne(id);
    if (!Object.values(SchedulePlanningMode).includes(mode)) {
      throw new ConflictException('Grafik rejalashtirish rejimi noto‘g‘ri');
    }
    return this.prisma.hospital.update({
      where: { id },
      data: { schedulePlanningMode: mode },
      select: { id: true, name: true, schedulePlanningMode: true },
    });
  }

  /**
   * Tenant self-service branding (2026-09-19, Odiljon so'rovi): DIRECTOR/ADMIN
   * o'z shifoxonasining logotipini yuklaydi. `hospitalId` chaqiruvchi
   * controller'da HAR DOIM JWT'dan olinadi (hikvision tuzatishidagi bilan bir
   * xil naqsh) — bu yerga kelguncha allaqachon tekshirilgan deb hisoblanadi.
   */
  async updateOwnLogo(hospitalId: string, imageBuffer: Buffer) {
    const hospital = await this.findOne(hospitalId);

    const filenameBase = `logo-${Date.now()}-${Math.round(Math.random() * 1e9)}`;
    const { filename } = await processAndSaveLogo(
      imageBuffer,
      UPLOAD_DIR,
      filenameBase,
    );
    const logoUrl = `/uploads/${filename}`;

    if (hospital.logoUrl) {
      const oldFile = path.join(
        UPLOAD_DIR,
        hospital.logoUrl.replace(/^\/uploads\//, ''),
      );
      if (fs.existsSync(oldFile)) fs.unlinkSync(oldFile);
    }

    return this.prisma.hospital.update({
      where: { id: hospitalId },
      data: { logoUrl },
      select: { id: true, name: true, logoUrl: true },
    });
  }

  async removeLogo(hospitalId: string) {
    const hospital = await this.findOne(hospitalId);
    const updated = await this.prisma.hospital.update({
      where: { id: hospitalId },
      data: { logoUrl: null },
      select: { id: true, name: true, logoUrl: true },
    });
    if (hospital.logoUrl) {
      const oldFile = path.join(UPLOAD_DIR, path.basename(hospital.logoUrl));
      if (fs.existsSync(oldFile)) fs.unlinkSync(oldFile);
    }
    return updated;
  }

  /**
   * Tenant self-service: DIRECTOR/ADMIN o'z shifoxonasi nomini o'zgartiradi.
   * `hospitalId` HAR DOIM JWT'dan (controller'da tekshirilgan).
   */
  async updateOwnInfo(hospitalId: string, data: { name?: string }) {
    await this.findOne(hospitalId);
    return this.prisma.hospital.update({
      where: { id: hospitalId },
      data,
      select: {
        id: true,
        name: true,
        logoUrl: true,
        address: true,
        phone: true,
      },
    });
  }

  async remove(id: string) {
    await this.findOne(id);
    return this.prisma.hospital.delete({ where: { id } });
  }

  async setBlocked(id: string, isBlocked: boolean) {
    await this.findOne(id);
    return this.prisma.hospital.update({
      where: { id },
      data: { isBlocked },
      select: { id: true, name: true, isBlocked: true },
    });
  }

  // Create a director user for a hospital
  async createDirector(
    hospitalId: string,
    dto: {
      username: string;
      password: string;
      fullName: string;
      phone?: string;
    },
  ) {
    const hospital = await this.findOne(hospitalId);

    const existing = await this.prisma.user.findUnique({
      where: { username: dto.username },
    });
    if (existing) throw new ConflictException('Bu username allaqachon mavjud');

    const bcrypt = await import('bcrypt');
    const hash = await bcrypt.hash(dto.password, 12);

    // Find or create default ADMIN position
    let pos = await this.prisma.position.findFirst({
      where: { hospitalId, name: 'Direktor' },
    });
    if (!pos) {
      pos = await this.prisma.position.create({
        data: { name: 'Direktor', hospitalId },
      });
    }

    let dept = await this.prisma.department.findFirst({
      where: { hospitalId, code: 'ADMIN' },
    });
    if (!dept) {
      dept = await this.prisma.department.create({
        data: { name: "Ma'muriyat", code: 'ADMIN', hospitalId },
      });
    }

    return this.prisma.$transaction(async (tx) => {
      // ── Eski direktor(lar) ni EMPLOYEE ga demote qilish ────────────────────
      // O'chirish o'rniga rol EMPLOYEE ga o'zgartiriladi — tarixiy ma'lumotlar saqlanadi
      const oldDirUsers = await tx.user.findMany({
        where: { hospitalId, role: 'DIRECTOR' },
      });
      for (const oldUser of oldDirUsers) {
        await tx.user.update({
          where: { id: oldUser.id },
          data: { role: 'EMPLOYEE' },
        });
      }

      // userId=null bo'lib qolgan "yetim" director employee larni o'chirish
      // (avval qo'lda user o'chirilgan holat uchun)
      await tx.employee.deleteMany({
        where: {
          hospitalId,
          userId: null,
          position: { name: 'Direktor' },
        },
      });

      // ── Yangi direktor yaratish ─────────────────────────────────────────────
      const user = await tx.user.create({
        data: {
          username: dto.username,
          passwordHash: hash,
          role: 'DIRECTOR',
          status: 'ACTIVE',
          hospitalId,
        },
      });

      const employee = await tx.employee.create({
        data: {
          fullName: dto.fullName,
          gender: 'MALE',
          phone: dto.phone,
          departmentId: dept.id,
          positionId: pos.id,
          baseSalary: 0,
          hospitalId,
          userId: user.id,
        },
      });

      return {
        user: { id: user.id, username: user.username, role: user.role },
        employee,
        hospital,
      };
    });
  }

  // Update director for a hospital
  async updateDirector(
    hospitalId: string,
    dto: {
      fullName?: string;
      phone?: string;
      password?: string;
    },
  ) {
    await this.findOne(hospitalId); // muassasa mavjudligini tekshiradi

    const dirUser = await this.prisma.user.findFirst({
      where: { hospitalId, role: 'DIRECTOR' },
      include: { employee: true },
    });
    if (!dirUser) throw new NotFoundException('Bosh vrach topilmadi');

    return this.prisma.$transaction(async (tx) => {
      if (dto.password) {
        const bcrypt = await import('bcrypt');
        const hash = await bcrypt.hash(dto.password, 12);
        await tx.user.update({
          where: { id: dirUser.id },
          data: { passwordHash: hash },
        });
      }

      if (dto.fullName !== undefined || dto.phone !== undefined) {
        if (dirUser.employee) {
          await tx.employee.update({
            where: { id: dirUser.employee.id },
            data: {
              ...(dto.fullName !== undefined && { fullName: dto.fullName }),
              ...(dto.phone !== undefined && { phone: dto.phone }),
            },
          });
        }
      }

      return { success: true, message: 'Bosh vrach yangilandi' };
    });
  }

  /** DIRECTOR: geofencing radiusini o'zgartirish (50–2000 metr) */
  async updateGpsRadius(hospitalId: string, radius: number) {
    if (radius < 50 || radius > 2000) {
      const { BadRequestException } = await import('@nestjs/common');
      throw new BadRequestException(
        "Radius 50 – 2000 metr oralig'ida bo'lishi kerak",
      );
    }
    return this.prisma.hospital.update({
      where: { id: hospitalId },
      data: { gpsRadius: radius },
      select: { id: true, gpsRadius: true },
    });
  }

  /** Geofence holati: markaz, radius va shaxsiy markazi bor xodimlar soni. */
  async getGps(hospitalId: string) {
    const [hospital, personalCenters] = await Promise.all([
      this.prisma.hospital.findUnique({
        where: { id: hospitalId },
        select: { gpsLat: true, gpsLng: true, gpsRadius: true },
      }),
      // Shaxsiy markaz muassasa markazidan USTUN — admin buni bilishi kerak
      this.prisma.employee.count({
        where: { hospitalId, firedAt: null, gpsLat: { not: null } },
      }),
    ]);
    return {
      gpsLat: hospital?.gpsLat ?? null,
      gpsLng: hospital?.gpsLng ?? null,
      gpsRadius: hospital?.gpsRadius ?? 200,
      personalCenters,
    };
  }

  /** DIRECTOR/ADMIN: o'z muassasasining geofence markazini belgilash. */
  async setGps(
    hospitalId: string,
    data: { lat: number; lng: number; radius?: number },
  ) {
    await this.prisma.hospital.update({
      where: { id: hospitalId },
      data: {
        gpsLat: data.lat,
        gpsLng: data.lng,
        ...(data.radius != null && { gpsRadius: data.radius }),
      },
    });
    return this.getGps(hospitalId);
  }

  /** DIRECTOR: kasalxona GPS ni reset qilish (qayta o'rnatish uchun) */
  async resetGps(hospitalId: string) {
    return this.prisma.hospital.update({
      where: { id: hospitalId },
      data: { gpsLat: null, gpsLng: null },
      select: { id: true, gpsLat: true, gpsLng: true },
    });
  }

  /** Kasalxonadagi barcha Telegram obunalarini o'chirish.
   *  Eski direktor o'chirilganda qolib ketgan subscriptionlarni tozalash uchun. */
  async resetTelegramSubs(hospitalId: string) {
    const { count } = await this.prisma.telegramSubscription.updateMany({
      where: { hospitalId, isActive: true },
      data: { isActive: false },
    });
    return {
      success: true,
      deactivated: count,
      message:
        count > 0
          ? `${count} ta Telegram obuna o'chirildi. Yangi bosh vrach /start orqali qayta ulana oladi.`
          : 'Faol Telegram obuna topilmadi.',
    };
  }

  // ── Assistant Admin biriktirish (SUPER_ADMIN, /panel/hospitals) ────────

  /** Shu shifoxonaga biriktirilgan barcha ASSISTANT_ADMIN'lar ro'yxati */
  async listAssistants(hospitalId: string) {
    await this.findOne(hospitalId);
    const rows = await this.prisma.hospitalAssistant.findMany({
      where: { hospitalId },
      include: {
        user: { select: { id: true, username: true, status: true } },
      },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map((r) => ({ assignmentId: r.id, ...r.user }));
  }

  /** Bitta ASSISTANT_ADMIN'ni shifoxonaga biriktirish (SUPER_ADMIN) */
  async assignAssistant(hospitalId: string, userId: string) {
    await this.findOne(hospitalId);
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new NotFoundException('Foydalanuvchi topilmadi');
    if (user.role !== 'ASSISTANT_ADMIN') {
      throw new ConflictException(
        'Faqat ASSISTANT_ADMIN roli shifoxonaga biriktirilishi mumkin',
      );
    }

    return this.prisma.hospitalAssistant.upsert({
      where: { userId_hospitalId: { userId, hospitalId } },
      create: { userId, hospitalId },
      update: {},
    });
  }

  /** Biriktirishni bekor qilish (SUPER_ADMIN) */
  async unassignAssistant(hospitalId: string, userId: string) {
    await this.prisma.hospitalAssistant
      .delete({ where: { userId_hospitalId: { userId, hospitalId } } })
      .catch(() => {
        /* yozuv topilmasa ham — natija bir xil (biriktirilmagan holat) */
      });
    return { success: true };
  }
}
