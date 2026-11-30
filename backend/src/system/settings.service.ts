import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

export interface Maintenance {
  enabled: boolean;
  message: string;
}

export const DEFAULT_MAINTENANCE_MESSAGE = 'FaciliTrack is under maintenance. Please try again later.';

// the editable system settings and their defaults
export const SETTING_DEFAULTS = {
  campusName: 'Cavite State University – Imus Campus',
  officeName: 'General Services Office',
  schoolYear: '',
} as const;
export type SettingKey = keyof typeof SETTING_DEFAULTS;

const MAINTENANCE_KEY = 'maintenance';
const CACHE_MS = 10_000;

// System settings and maintenance mode, stored in SystemSetting. Maintenance
// is read on every request, so it is cached for a few seconds.
@Injectable()
export class SettingsService {
  private cached: { at: number; value: Maintenance } | null = null;

  constructor(private prisma: PrismaService) {}

  async maintenance(): Promise<Maintenance> {
    if (this.cached && Date.now() - this.cached.at < CACHE_MS) return this.cached.value;
    const row = await this.prisma.systemSetting.findUnique({ where: { key: MAINTENANCE_KEY } });
    const v = (row?.value ?? {}) as Partial<Maintenance>;
    const value = { enabled: v.enabled === true, message: v.message?.trim() || DEFAULT_MAINTENANCE_MESSAGE };
    this.cached = { at: Date.now(), value };
    return value;
  }

  async setMaintenance(value: Maintenance, userId: string) {
    const clean = { enabled: value.enabled, message: value.message.trim() || DEFAULT_MAINTENANCE_MESSAGE };
    await this.upsert(MAINTENANCE_KEY, clean, userId);
    this.cached = { at: Date.now(), value: clean };
    return clean;
  }

  async all(): Promise<Record<SettingKey, string>> {
    const rows = await this.prisma.systemSetting.findMany({ where: { key: { in: Object.keys(SETTING_DEFAULTS) } } });
    const out = { ...SETTING_DEFAULTS } as Record<SettingKey, string>;
    for (const r of rows) if (typeof r.value === 'string') out[r.key as SettingKey] = r.value;
    return out;
  }

  async update(values: Partial<Record<SettingKey, string>>, userId: string) {
    const before = await this.all();
    for (const [k, v] of Object.entries(values)) {
      if (v !== undefined && k in SETTING_DEFAULTS) await this.upsert(k, v.trim(), userId);
    }
    return { before, after: await this.all() };
  }

  private upsert(key: string, value: Prisma.InputJsonValue, userId: string) {
    return this.prisma.systemSetting.upsert({
      where: { key },
      create: { key, value, updatedById: userId },
      update: { value, updatedById: userId },
    });
  }
}
