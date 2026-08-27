import { Type } from 'class-transformer';
import { IsArray, IsInt, IsNumber, IsOptional, IsString, Min, ValidateNested } from 'class-validator';

export class QueryInventoryDto {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) skuId?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) warehouseId?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) pageSize?: number;
}
export class DocumentItemDto {
  @Type(() => Number) @IsInt() @Min(1) skuId: number;
  @Type(() => Number) @IsInt() @Min(1) quantity: number;
  @IsOptional() @Type(() => Number) @IsNumber() @Min(0) price?: number;
}
export class CreatePurchaseDto {
  @Type(() => Number) @IsInt() @Min(1) supplierId: number;
  @Type(() => Number) @IsInt() @Min(1) warehouseId: number;
  @IsArray() @ValidateNested({ each: true }) @Type(() => DocumentItemDto) items: DocumentItemDto[];
  @IsOptional() @Type(() => Number) @IsNumber() @Min(0) discount?: number;
  @IsOptional() @IsString() remark?: string;
}
export class CreateReceiptDto {
  @Type(() => Number) @IsInt() @Min(1) purchaseId: number;
  @IsArray() @ValidateNested({ each: true }) @Type(() => DocumentItemDto) items: DocumentItemDto[];
  @IsOptional() @IsString() remark?: string;
}
export class CreatePurchaseReturnDto {
  @Type(() => Number) @IsInt() @Min(1) receiptId: number;
  @IsArray() @ValidateNested({ each: true }) @Type(() => DocumentItemDto) items: DocumentItemDto[];
  @IsOptional() @IsString() remark?: string;
}
export class CreateTransferDto {
  @Type(() => Number) @IsInt() @Min(1) fromId: number;
  @Type(() => Number) @IsInt() @Min(1) toId: number;
  @IsArray() @ValidateNested({ each: true }) @Type(() => DocumentItemDto) items: DocumentItemDto[];
  @IsOptional() @IsString() remark?: string;
}
export class AdjustmentItemDto {
  @Type(() => Number) @IsInt() @Min(1) skuId: number;
  @Type(() => Number) @IsInt() @Min(0) actualQty: number;
}
export class CreateAdjustmentDto {
  @Type(() => Number) @IsInt() @Min(1) warehouseId: number;
  @IsArray() @ValidateNested({ each: true }) @Type(() => AdjustmentItemDto) items: AdjustmentItemDto[];
  @IsOptional() @IsString() remark?: string;
}
