import { Body, Controller, Get, Param, ParseIntPipe, Post, Query, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { RequirePermissions } from '@/auth/decorators/permissions.decorator';
import { JwtAuthGuard } from '@/auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '@/auth/guards/permissions.guard';
import { CreateAdjustmentDto, CreatePurchaseDto, CreatePurchaseReturnDto, CreateReceiptDto, CreateTransferDto, QueryInventoryDto } from './dto/inventory.dto';
import { ProcurementService } from './procurement.service';

@ApiTags('后台接口/库存与采购')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller()
export class InventoryController {
  constructor(private readonly service: ProcurementService) {}
  private actor(req: any) { return Number(req.user?.userId ?? req.user?.sub); }

  @Get('inventories') @RequirePermissions('inventory:read') inventories(@Query() q: QueryInventoryDto) { return this.service.listInventories(q); }
  @Get('inventory-logs') @RequirePermissions('inventory:read') logs(@Query() q: QueryInventoryDto) { return this.service.listLogs(q); }

  @Get('purchases') @RequirePermissions('purchase:read') purchases() { return this.service.listPurchases(); }
  @Post('purchases') @RequirePermissions('purchase:create') createPurchase(@Body() d: CreatePurchaseDto, @Req() r: any) { return this.service.createPurchase(d, this.actor(r)); }
  @Post('purchases/:id/approve') @RequirePermissions('purchase:approve') approvePurchase(@Param('id', ParseIntPipe) id: number) { return this.service.approvePurchase(id); }

  @Get('purchase-receipts') @RequirePermissions('purchase-receipt:read') receipts() { return this.service.listReceipts(); }
  @Post('purchase-receipts') @RequirePermissions('purchase-receipt:create') createReceipt(@Body() d: CreateReceiptDto, @Req() r: any) { return this.service.createReceipt(d, this.actor(r)); }
  @Post('purchase-receipts/:id/confirm') @RequirePermissions('purchase-receipt:confirm') confirmReceipt(@Param('id', ParseIntPipe) id: number, @Req() r: any) { return this.service.confirmReceipt(id, this.actor(r)); }

  @Get('purchase-returns') @RequirePermissions('purchase-return:read') returns() { return this.service.listReturns(); }
  @Post('purchase-returns') @RequirePermissions('purchase-return:create') createReturn(@Body() d: CreatePurchaseReturnDto, @Req() r: any) { return this.service.createReturn(d, this.actor(r)); }
  @Post('purchase-returns/:id/approve') @RequirePermissions('purchase-return:approve') approveReturn(@Param('id', ParseIntPipe) id: number) { return this.service.approveReturn(id); }
  @Post('purchase-returns/:id/complete') @RequirePermissions('purchase-return:complete') completeReturn(@Param('id', ParseIntPipe) id: number, @Req() r: any) { return this.service.completeReturn(id, this.actor(r)); }

  @Get('transfers') @RequirePermissions('transfer:read') transfers() { return this.service.listTransfers(); }
  @Post('transfers') @RequirePermissions('transfer:create') createTransfer(@Body() d: CreateTransferDto, @Req() r: any) { return this.service.createTransfer(d, this.actor(r)); }
  @Post('transfers/:id/out') @RequirePermissions('transfer:out') transferOut(@Param('id', ParseIntPipe) id: number, @Req() r: any) { return this.service.transferOut(id, this.actor(r)); }
  @Post('transfers/:id/in') @RequirePermissions('transfer:in') transferIn(@Param('id', ParseIntPipe) id: number, @Req() r: any) { return this.service.transferIn(id, this.actor(r)); }

  @Get('adjustments') @RequirePermissions('adjustment:read') adjustments() { return this.service.listAdjustments(); }
  @Post('adjustments') @RequirePermissions('adjustment:create') createAdjustment(@Body() d: CreateAdjustmentDto, @Req() r: any) { return this.service.createAdjustment(d, this.actor(r)); }
  @Post('adjustments/:id/approve') @RequirePermissions('adjustment:approve') approveAdjustment(@Param('id', ParseIntPipe) id: number) { return this.service.approveAdjustment(id); }
  @Post('adjustments/:id/complete') @RequirePermissions('adjustment:complete') completeAdjustment(@Param('id', ParseIntPipe) id: number, @Req() r: any) { return this.service.completeAdjustment(id, this.actor(r)); }
}
