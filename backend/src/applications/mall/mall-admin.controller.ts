import { BadRequestException, Body, Controller, Delete, Get, NotFoundException, Param, ParseIntPipe, Patch, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '@/auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '@/auth/guards/permissions.guard';
import { RequirePermissions } from '@/auth/decorators/permissions.decorator';
import { TenantPrismaService } from '@/infrastructure/prisma/tenant-prisma.service';
import { BalanceAdjustDto, CouponCreateDto, CouponExchangeCodeCreateDto, CouponUpdateDto, RechargeActivityDto, RechargeActivityUpdateDto, RechargePackageDto, RechargePackageUpdateDto, ReviewAuditDto, ReviewReplyDto } from './mall.dto';
import { randomBytes } from 'node:crypto';
import { MallService } from './mall.service';

@ApiTags('后台接口/商城营销') @ApiBearerAuth() @UseGuards(JwtAuthGuard, PermissionsGuard) @Controller('mall-admin')
export class MallAdminController {
  constructor(private readonly prisma: TenantPrismaService, private readonly mall: MallService) {}
  @Get('coupons') @RequirePermissions('coupon:read') coupons() { return this.prisma.coupon.findMany({ where: this.prisma.withTenantWhere({ deletedAt: null }), orderBy: { id: 'desc' } }); }
  @Post('coupons') @RequirePermissions('coupon:create') createCoupon(@Body() dto: CouponCreateDto) { const { claimStartTime, claimEndTime, startTime, endTime, ...rest } = dto; return this.prisma.coupon.create({ data: this.prisma.withTenantData({ ...rest, claimStartTime: claimStartTime ? new Date(claimStartTime) : undefined, claimEndTime: claimEndTime ? new Date(claimEndTime) : undefined, startTime: new Date(startTime), endTime: new Date(endTime) }) as any }); }
  @Patch('coupons/:id') @RequirePermissions('coupon:update') updateCoupon(@Param('id', ParseIntPipe) id: number, @Body() dto: CouponUpdateDto) { const { claimStartTime, claimEndTime, startTime, endTime, ...rest } = dto; return this.prisma.coupon.update({ where: this.prisma.withTenantWhere({ id }), data: { ...rest, ...(claimStartTime === undefined ? {} : { claimStartTime: claimStartTime ? new Date(claimStartTime) : null }), ...(claimEndTime === undefined ? {} : { claimEndTime: claimEndTime ? new Date(claimEndTime) : null }), ...(startTime === undefined ? {} : { startTime: new Date(startTime) }), ...(endTime === undefined ? {} : { endTime: new Date(endTime) }) } as any }); }
  @Delete('coupons/:id') @RequirePermissions('coupon:delete') deleteCoupon(@Param('id', ParseIntPipe) id: number) { return this.prisma.coupon.update({ where: this.prisma.withTenantWhere({ id }), data: { deletedAt: new Date(), isEnabled: false } }); }
  @Get('coupon-exchange-codes') @RequirePermissions('coupon:read') exchangeCodes() { return this.prisma.couponExchangeCode.findMany({ where: this.prisma.withTenantWhere(), include: { coupon: true, customer: true }, orderBy: { id: 'desc' } }); }
  @Post('coupon-exchange-codes') @RequirePermissions('coupon:create') createExchangeCodes(@Body() dto: CouponExchangeCodeCreateDto) {
    if (dto.count > 10000) throw new BadRequestException('单次最多生成 10000 个兑换码');
    return this.prisma.runInTransaction(async (tx) => {
      const coupon = await tx.coupon.findFirst({ where: { tenantId: this.prisma.requireTenantId(), id: dto.couponId, deletedAt: null, isEnabled: true } });
      if (!coupon) throw new NotFoundException('优惠券不存在');
      const data = Array.from({ length: dto.count }, () => ({ tenantId: this.prisma.requireTenantId(), couponId: dto.couponId, code: `CP${randomBytes(10).toString('hex').toUpperCase()}`, expiresAt: dto.expiresAt ? new Date(dto.expiresAt) : null }));
      await tx.couponExchangeCode.createMany({ data });
      return { count: data.length };
    });
  }
  @Get('coupon-receives') @RequirePermissions('coupon:read') receives() { return this.prisma.couponReceive.findMany({ where: this.prisma.withTenantWhere(), include: { coupon: true, customer: true, order: true }, orderBy: { id: 'desc' } }); }
  @Get('balance-accounts') @RequirePermissions('balance:read') balances() { return this.prisma.balanceAccount.findMany({ where: this.prisma.withTenantWhere(), include: { customer: true } }); }
  @Get('recharge-packages') @RequirePermissions('recharge-package:read') async packages() {
    const rows = await this.prisma.mallRechargePackage.findMany({
      where: this.prisma.withTenantWhere({ deletedAt: null }),
      include: { activities: { include: { activity: true }, orderBy: [{ sort: 'asc' }, { id: 'asc' }] } },
      orderBy: [{ sort: 'asc' }, { id: 'desc' }],
    });
    return rows.map((row) => this.presentPackage(row));
  }
  @Post('recharge-packages') @RequirePermissions('recharge-package:create') async createPackage(@Body() dto: RechargePackageDto) {
    const tenantId = this.prisma.requireTenantId();
    const { activityIds = [], ...payload } = dto;
    const created = await this.prisma.runInTransaction(async (tx) => {
      await this.assertActivities(tx, tenantId, activityIds);
      const pkg = await tx.mallRechargePackage.create({ data: { tenantId, ...payload, bonusAmount: dto.bonusAmount ?? 0 } });
      if (activityIds.length) await tx.mallRechargePackageActivity.createMany({ data: activityIds.map((activityId, sort) => ({ tenantId, packageId: pkg.id, activityId, sort })) });
      return tx.mallRechargePackage.findFirst({ where: { tenantId, id: pkg.id }, include: { activities: { include: { activity: true }, orderBy: [{ sort: 'asc' }, { id: 'asc' }] } } });
    });
    return this.presentPackage(created);
  }
  @Patch('recharge-packages/:id') @RequirePermissions('recharge-package:update') async updatePackage(@Param('id', ParseIntPipe) id: number, @Body() dto: RechargePackageUpdateDto) {
    const tenantId = this.prisma.requireTenantId();
    const { activityIds, ...payload } = dto;
    const updated = await this.prisma.runInTransaction(async (tx) => {
      const existing = await tx.mallRechargePackage.findFirst({ where: { tenantId, id, deletedAt: null } });
      if (!existing) throw new NotFoundException('充值套餐不存在');
      if (activityIds !== undefined) await this.assertActivities(tx, tenantId, activityIds);
      await tx.mallRechargePackage.update({ where: { tenantId, id }, data: payload });
      if (activityIds !== undefined) {
        await tx.mallRechargePackageActivity.deleteMany({ where: { tenantId, packageId: id } });
        if (activityIds.length) await tx.mallRechargePackageActivity.createMany({ data: activityIds.map((activityId, sort) => ({ tenantId, packageId: id, activityId, sort })) });
      }
      return tx.mallRechargePackage.findFirst({ where: { tenantId, id }, include: { activities: { include: { activity: true }, orderBy: [{ sort: 'asc' }, { id: 'asc' }] } } });
    });
    return this.presentPackage(updated);
  }
  @Delete('recharge-packages/:id') @RequirePermissions('recharge-package:delete') deletePackage(@Param('id', ParseIntPipe) id: number) { return this.prisma.mallRechargePackage.update({ where: this.prisma.withTenantWhere({ id }), data: { deletedAt: new Date(), isEnabled: false } }); }
  @Get('recharge-activities') @RequirePermissions('recharge-activity:read') activities() { return this.prisma.mallRechargeActivity.findMany({ where: this.prisma.withTenantWhere({ deletedAt: null }), orderBy: [{ sort: 'asc' }, { id: 'desc' }] }); }
  @Post('recharge-activities') @RequirePermissions('recharge-activity:create') createActivity(@Body() dto: RechargeActivityDto) { const { startTime, endTime, ...rest } = dto; this.assertActivityRange(startTime, endTime); return this.prisma.mallRechargeActivity.create({ data: this.prisma.withTenantData({ ...rest, bonusAmount: dto.bonusAmount ?? 0, startTime: startTime ? new Date(startTime) : null, endTime: endTime ? new Date(endTime) : null }) as any }); }
  @Patch('recharge-activities/:id') @RequirePermissions('recharge-activity:update') async updateActivity(@Param('id', ParseIntPipe) id: number, @Body() dto: RechargeActivityUpdateDto) { const existing = await this.prisma.mallRechargeActivity.findFirst({ where: this.prisma.withTenantWhere({ id, deletedAt: null }) }); if (!existing) throw new NotFoundException('充值活动不存在'); const { startTime, endTime, ...rest } = dto; this.assertActivityRange(startTime === undefined ? existing.startTime : startTime, endTime === undefined ? existing.endTime : endTime); return this.prisma.mallRechargeActivity.update({ where: this.prisma.withTenantWhere({ id }), data: { ...rest, ...(startTime === undefined ? {} : { startTime: startTime ? new Date(startTime) : null }), ...(endTime === undefined ? {} : { endTime: endTime ? new Date(endTime) : null }) } as any }); }
  @Delete('recharge-activities/:id') @RequirePermissions('recharge-activity:delete') deleteActivity(@Param('id', ParseIntPipe) id: number) { return this.prisma.mallRechargeActivity.update({ where: this.prisma.withTenantWhere({ id }), data: { deletedAt: new Date(), isEnabled: false } }); }
  @Get('recharge-orders') @RequirePermissions('balance:read') rechargeOrders() { return this.prisma.balanceRechargeOrder.findMany({ where: this.prisma.withTenantWhere({ deletedAt: null }), include: { customer: true, account: true }, orderBy: { id: 'desc' } }); }
  @Post('balance-adjustments') @RequirePermissions('balance:update') adjustBalance(@Body() dto: BalanceAdjustDto) { return this.mall.adjustBalance(dto); }
  @Get('reviews') @RequirePermissions('review:read') reviews() { return this.mall.adminReviews(); }
  @Patch('reviews/:id/audit') @RequirePermissions('review:audit') auditReview(@Param('id', ParseIntPipe) id: number, @Body() dto: ReviewAuditDto) { return this.mall.auditReview(id, dto); }
  @Post('reviews/:id/approve') @RequirePermissions('review:audit') approveReview(@Param('id', ParseIntPipe) id: number) { return this.mall.auditReview(id, { status: 'APPROVED' }); }
  @Post('reviews/:id/reject') @RequirePermissions('review:audit') rejectReview(@Param('id', ParseIntPipe) id: number) { return this.mall.auditReview(id, { status: 'REJECTED' }); }
  @Patch('reviews/:id/reply') @RequirePermissions('review:reply') replyReview(@Param('id', ParseIntPipe) id: number, @Body() dto: ReviewReplyDto) { return this.mall.replyReview(id, dto); }

  private async assertActivities(tx: any, tenantId: number, activityIds: number[]) {
    if (!activityIds.length) return;
    const count = await tx.mallRechargeActivity.count({ where: { tenantId, id: { in: activityIds }, deletedAt: null } });
    if (count !== activityIds.length) throw new BadRequestException('存在无效或跨租户的充值活动');
  }

  private presentPackage(row: any) {
    if (!row) throw new NotFoundException('充值套餐不存在');
    return { ...row, activities: (row.activities ?? []).map((relation: any) => relation.activity) };
  }

  private assertActivityRange(startTime?: string | Date | null, endTime?: string | Date | null) {
    if (startTime && endTime && new Date(endTime).getTime() <= new Date(startTime).getTime()) {
      throw new BadRequestException('结束时间必须晚于开始时间');
    }
  }
}
