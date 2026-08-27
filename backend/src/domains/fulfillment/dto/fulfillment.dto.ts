import { Type } from 'class-transformer';
import { PartialType } from '@nestjs/swagger';
import { IsArray, IsBoolean, IsIn, IsInt, IsNumber, IsObject, IsOptional, IsString, Max, Min, ValidateNested } from 'class-validator';

export class OrderItemDto {
  @Type(() => Number) @IsInt() @Min(1) skuId: number;
  @Type(() => Number) @IsInt() @Min(1) warehouseId: number;
  @Type(() => Number) @IsInt() @Min(1) quantity: number;
  @Type(() => Number) @IsNumber() @Min(0) price: number;
}
export class CreateOrderDto {
  @Type(() => Number) @IsInt() @Min(1) customerId: number;
  @IsArray() @ValidateNested({ each: true }) @Type(() => OrderItemDto) items: OrderItemDto[];
  @IsOptional() @Type(() => Number) @IsNumber() @Min(0) discount?: number;
  @IsOptional() @Type(() => Number) @IsNumber() @Min(0) freight?: number;
  @IsOptional() @IsString() receiverName?: string;
  @IsOptional() @IsString() receiverPhone?: string;
  @IsOptional() @IsString() receiverAddress?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) customerAddressId?: number;
  @IsOptional() @IsString() remark?: string;
}
export class ShipmentItemDto { @Type(() => Number) @IsInt() @Min(1) orderItemId: number; @Type(() => Number) @IsInt() @Min(1) quantity: number; }
export class CreateShipmentDto {
  @Type(() => Number) @IsInt() @Min(1) orderId: number;
  @Type(() => Number) @IsInt() @Min(1) warehouseId: number;
  @IsArray() @ValidateNested({ each: true }) @Type(() => ShipmentItemDto) items: ShipmentItemDto[];
  @IsOptional() @IsString() logisticsCompany?: string;
  @IsOptional() @IsString() trackingNo?: string;
  @IsOptional() @IsString() remark?: string;
}
export class SaleReturnItemDto { @Type(() => Number) @IsInt() @Min(1) shipmentItemId: number; @Type(() => Number) @IsInt() @Min(1) quantity: number; }
export class CreateSaleReturnDto { @Type(() => Number) @IsInt() @Min(1) shipmentId: number; @IsArray() @ValidateNested({ each: true }) @Type(() => SaleReturnItemDto) items: SaleReturnItemDto[]; @IsOptional() @IsString() remark?: string; }
export class CreatePaymentDto {
  @IsIn(['RECEIPT', 'PAYMENT']) type: 'RECEIPT' | 'PAYMENT';
  @IsString() bizType: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) orderId?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) purchaseId?: number;
  @Type(() => Number) @IsNumber() @Min(0.01) amount: number;
  @IsIn(['CASH','BANK','ALIPAY','WECHAT','CREDIT','BALANCE']) method: 'CASH'|'BANK'|'ALIPAY'|'WECHAT'|'CREDIT'|'BALANCE';
  @IsOptional() @IsString() remark?: string;
}
export class CompletePaymentDto { @IsOptional() @IsString() thirdTradeNo?: string; @IsOptional() @IsObject() payload?: Record<string, unknown>; }
export class CreateRefundDto { @Type(() => Number) @IsInt() @Min(1) paymentId: number; @Type(() => Number) @IsNumber() @Min(0.01) amount: number; @IsOptional() @IsString() reason?: string; }
export class CompleteRefundDto { @IsOptional() @IsString() thirdRefundNo?: string; @IsOptional() @IsObject() payload?: Record<string, unknown>; }

export class CreatePrintTemplateDto {
  @IsString() name: string;
  @IsString() bizType: string;
  @IsOptional() @Type(() => Number) @IsNumber() @Min(0.01) @Max(50) paperWidth?: number;
  @IsOptional() @Type(() => Number) @IsNumber() @Min(0.01) @Max(300) paperHeight?: number;
  @IsOptional() @IsObject() content?: Record<string, unknown>;
  @IsOptional() @IsString() description?: string;
  @IsOptional() @Type(() => Number) @IsInt() sort?: number;
  @IsOptional() @IsBoolean() isEnabled?: boolean;
}
export class UpdatePrintTemplateDto extends PartialType(CreatePrintTemplateDto) {}
export class CreatePrinterDto { @IsString() name: string; @IsString() device: string; @IsOptional() @IsString() remark?: string; }
export class UpdatePrinterDto extends PartialType(CreatePrinterDto) {}
export class CreatePrinterConfigDto {
  @IsString() name: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) templateId?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) printerId?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) copies?: number;
  @IsOptional() @Type(() => Number) @IsInt() @IsIn([0, 90, 180, 270]) orientation?: number;
  @IsOptional() @Type(() => Number) @IsInt() gapType?: number;
  @IsOptional() @IsString() paperType?: string;
  @IsOptional() @Type(() => Number) @IsInt() printSpeed?: number;
  @IsOptional() @Type(() => Number) @IsInt() printDarkness?: number;
  @IsOptional() @IsString() printMode?: string;
  @IsOptional() @IsBoolean() isDefault?: boolean;
  @IsOptional() @IsBoolean() isEnabled?: boolean;
  @IsOptional() @IsString() remark?: string;
}
export class UpdatePrinterConfigDto extends PartialType(CreatePrinterConfigDto) {}
