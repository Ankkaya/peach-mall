import { Body, Controller, Delete, Get, Param, ParseIntPipe, Patch, Post, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { RequirePermissions } from '@/auth/decorators/permissions.decorator';
import { JwtAuthGuard } from '@/auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '@/auth/guards/permissions.guard';
import { FulfillmentService } from './fulfillment.service';
import { CompletePaymentDto, CompleteRefundDto, CreateOrderDto, CreatePaymentDto, CreatePrintTemplateDto, CreatePrinterConfigDto, CreatePrinterDto, CreateRefundDto, CreateSaleReturnDto, CreateShipmentDto, UpdatePrinterConfigDto, UpdatePrinterDto, UpdatePrintTemplateDto } from './dto/fulfillment.dto';

@ApiTags('后台接口/销售履约与交易') @ApiBearerAuth() @UseGuards(JwtAuthGuard, PermissionsGuard) @Controller()
export class FulfillmentController {
  constructor(private readonly service: FulfillmentService) {} private actor(req: any) { return Number(req.user?.userId ?? req.user?.sub); }
  @Get('orders') @RequirePermissions('order:read') orders() { return this.service.listOrders(); }
  @Get('orders/:id') @RequirePermissions('order:read') order(@Param('id', ParseIntPipe) id: number) { return this.service.getOrder(id); }
  @Post('orders') @RequirePermissions('order:create') createOrder(@Body() d: CreateOrderDto, @Req() r: any) { return this.service.createOrder(d, this.actor(r)); }
  @Post('orders/:id/confirm') @RequirePermissions('order:confirm') confirmOrder(@Param('id', ParseIntPipe) id: number) { return this.service.confirmOrder(id); }
  @Post('orders/:id/cancel') @RequirePermissions('order:cancel') cancelOrder(@Param('id', ParseIntPipe) id: number) { return this.service.cancelOrder(id); }
  @Get('shipments') @RequirePermissions('shipment:read') shipments() { return this.service.listShipments(); }
  @Post('shipments') @RequirePermissions('shipment:create') createShipment(@Body() d: CreateShipmentDto, @Req() r: any) { return this.service.createShipment(d, this.actor(r)); }
  @Post('shipments/:id/ship') @RequirePermissions('order:ship') ship(@Param('id', ParseIntPipe) id: number, @Req() r: any) { return this.service.ship(id, this.actor(r)); }
  @Post('shipments/:id/cancel') @RequirePermissions('shipment:cancel') cancelShipment(@Param('id', ParseIntPipe) id: number) { return this.service.cancelShipment(id); }
  @Post('shipments/:id/receive') @RequirePermissions('shipment:receive') receive(@Param('id', ParseIntPipe) id: number) { return this.service.receiveShipment(id); }
  @Get('sale-returns') @RequirePermissions('sale-return:read') returns() { return this.service.listSaleReturns(); }
  @Post('sale-returns') @RequirePermissions('sale-return:create') createReturn(@Body() d: CreateSaleReturnDto, @Req() r: any) { return this.service.createSaleReturn(d, this.actor(r)); }
  @Post('sale-returns/:id/approve') @RequirePermissions('sale-return:approve') approveReturn(@Param('id', ParseIntPipe) id: number) { return this.service.approveSaleReturn(id); }
  @Post('sale-returns/:id/complete') @RequirePermissions('sale-return:complete') completeReturn(@Param('id', ParseIntPipe) id: number, @Req() r: any) { return this.service.completeSaleReturn(id, this.actor(r)); }
  @Get('payments') @RequirePermissions('payment:read') payments() { return this.service.listPayments(); }
  @Post('payments') @RequirePermissions('payment:create') createPayment(@Body() d: CreatePaymentDto, @Req() r: any) { return this.service.createPayment(d, this.actor(r)); }
  @Post('payments/:id/complete') @RequirePermissions('payment:complete') completePayment(@Param('id', ParseIntPipe) id: number, @Body() d: CompletePaymentDto) { return this.service.completePayment(id, d.thirdTradeNo, d.payload); }
  @Get('payment-refunds') @RequirePermissions('payment-refund:read') refunds() { return this.service.listRefunds(); }
  @Post('payment-refunds') @RequirePermissions('order:refund') createRefund(@Body() d: CreateRefundDto, @Req() r: any) { return this.service.createRefund(d, this.actor(r)); }
  @Post('payment-refunds/:id/submit') @RequirePermissions('order:refund') submitWechatRefund(@Param('id', ParseIntPipe) id: number) { return this.service.submitWechatRefund(id); }
  @Post('payment-refunds/:id/complete') @RequirePermissions('payment-refund:complete') completeRefund(@Param('id', ParseIntPipe) id: number, @Body() d: CompleteRefundDto) { return this.service.completeRefund(id, d.thirdRefundNo, d.payload); }
  @Get('print-templates') @RequirePermissions('print-template:read') templates() { return this.service.listPrintTemplates(); }
  @Post('print-templates') @RequirePermissions('print-template:create') createTemplate(@Body() d: CreatePrintTemplateDto) { return this.service.createPrintTemplate(d); }
  @Patch('print-templates/:id') @RequirePermissions('print-template:update') updateTemplate(@Param('id', ParseIntPipe) id: number, @Body() d: UpdatePrintTemplateDto) { return this.service.updatePrintTemplate(id, d); }
  @Delete('print-templates/:id') @RequirePermissions('print-template:delete') deleteTemplate(@Param('id', ParseIntPipe) id: number) { return this.service.deletePrintTemplate(id); }
  @Get('printers') @RequirePermissions('printer:read') printers() { return this.service.listPrinters(); }
  @Post('printers') @RequirePermissions('printer:create') createPrinter(@Body() d: CreatePrinterDto) { return this.service.createPrinter(d); }
  @Patch('printers/:id') @RequirePermissions('printer:update') updatePrinter(@Param('id', ParseIntPipe) id: number, @Body() d: UpdatePrinterDto) { return this.service.updatePrinter(id, d); }
  @Delete('printers/:id') @RequirePermissions('printer:delete') deletePrinter(@Param('id', ParseIntPipe) id: number) { return this.service.deletePrinter(id); }
  @Get('printer-configs') @RequirePermissions('printer-config:read') configs() { return this.service.listPrinterConfigs(); }
  @Post('printer-configs') @RequirePermissions('printer-config:create') createConfig(@Body() d: CreatePrinterConfigDto) { return this.service.createPrinterConfig(d); }
  @Patch('printer-configs/:id') @RequirePermissions('printer-config:update') updateConfig(@Param('id', ParseIntPipe) id: number, @Body() d: UpdatePrinterConfigDto) { return this.service.updatePrinterConfig(id, d); }
  @Delete('printer-configs/:id') @RequirePermissions('printer-config:delete') deleteConfig(@Param('id', ParseIntPipe) id: number) { return this.service.deletePrinterConfig(id); }
}
