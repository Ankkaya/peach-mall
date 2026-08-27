import { Type } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { ArrayUnique, IsArray, IsBoolean, IsDateString, IsIn, IsInt, IsNumber, IsOptional, IsString, Max, MaxLength, Min, MinLength } from 'class-validator';

export class CustomerLoginDto {
  @ApiProperty() @IsString() account: string;
  @ApiProperty({ format: 'password' }) @IsString() password: string;
}

export class CustomerRefreshDto {
  @ApiProperty() @IsString() refreshToken: string;
}

export class CustomerWechatLoginDto {
  @ApiProperty({ description: '微信 wx.login 返回的短期 code' }) @IsString() code: string;
  @ApiPropertyOptional() @IsOptional() @IsString() nickname?: string;
}

export class AddressDto {
  @ApiProperty() @IsString() receiverName: string;
  @ApiProperty() @IsString() receiverPhone: string;
  @ApiProperty() @IsString() address: string;
  @ApiPropertyOptional() @IsOptional() @IsString() province?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() city?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() district?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() postalCode?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() tag?: string;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isDefault?: boolean;
}

export class CartItemDto {
  @ApiProperty({ minimum: 1 }) @Type(() => Number) @IsInt() @Min(1) skuId: number;
  @ApiProperty({ minimum: 1 }) @Type(() => Number) @IsInt() @Min(1) quantity: number;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() selected?: boolean;
}

export class CouponCreateDto {
  @ApiProperty() @IsString() name: string;
  @ApiProperty() @IsString() code: string;
  @ApiProperty({ enum: ['CASH', 'DISCOUNT', 'INSTANT_REDUCTION'] }) @IsIn(['CASH', 'DISCOUNT', 'INSTANT_REDUCTION']) type: 'CASH' | 'DISCOUNT' | 'INSTANT_REDUCTION';
  @ApiProperty({ minimum: 0 }) @Type(() => Number) @IsNumber() @Min(0) thresholdAmount: number;
  @ApiProperty({ minimum: 0 }) @Type(() => Number) @IsNumber() @Min(0) discountAmount: number;
  @ApiPropertyOptional({ minimum: 1, maximum: 100 }) @Type(() => Number) @IsInt() @Min(1) @Max(100) @IsOptional() discountRate?: number;
  @ApiPropertyOptional({ minimum: 0 }) @Type(() => Number) @IsNumber() @Min(0) @IsOptional() maxDiscountAmount?: number;
  @ApiPropertyOptional({ minimum: 1 }) @Type(() => Number) @IsInt() @Min(1) @IsOptional() totalCount?: number;
  @ApiPropertyOptional({ minimum: 1 }) @Type(() => Number) @IsInt() @Min(1) @IsOptional() perLimit?: number;
  @ApiPropertyOptional({ format: 'date-time' }) @IsDateString() @IsOptional() claimStartTime?: string;
  @ApiPropertyOptional({ format: 'date-time' }) @IsDateString() @IsOptional() claimEndTime?: string;
  @ApiProperty({ format: 'date-time' }) @IsDateString() startTime: string;
  @ApiProperty({ format: 'date-time' }) @IsDateString() endTime: string;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isPublic?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isEnabled?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsString() description?: string;
  @ApiPropertyOptional() @Type(() => Number) @IsInt() @IsOptional() sort?: number;
}

export class CouponUpdateDto extends PartialType(CouponCreateDto) {}

export class CouponExchangeDto {
  @ApiProperty() @IsString() code: string;
}

export class CouponUseDto {
  @ApiProperty({ minimum: 1 }) @Type(() => Number) @IsInt() @Min(1) receiveId: number;
  @ApiPropertyOptional({ minimum: 1 }) @Type(() => Number) @IsInt() @Min(1) @IsOptional() orderId?: number;
}

export class CouponExchangeCodeCreateDto {
  @ApiProperty({ minimum: 1 }) @Type(() => Number) @IsInt() @Min(1) couponId: number;
  @ApiProperty({ minimum: 1, maximum: 10000 }) @Type(() => Number) @IsInt() @Min(1) count: number;
  @ApiPropertyOptional({ format: 'date-time' }) @IsDateString() @IsOptional() expiresAt?: string;
}

export class RechargeDto {
  @ApiProperty({ minimum: 0.01 }) @Type(() => Number) @IsNumber() @Min(0.01) amount: number;
  @ApiPropertyOptional({ minimum: 1 }) @Type(() => Number) @IsInt() @Min(1) @IsOptional() packageId?: number;
  @ApiPropertyOptional({ minimum: 1 }) @Type(() => Number) @IsInt() @Min(1) @IsOptional() activityId?: number;
  @ApiPropertyOptional() @IsOptional() @IsString() remark?: string;
}

export class CheckoutDto {
  @ApiPropertyOptional({ minimum: 1 }) @IsOptional() @Type(() => Number) @IsInt() @Min(1) addressId?: number;
  @ApiPropertyOptional({ minimum: 1 }) @IsOptional() @Type(() => Number) @IsInt() @Min(1) couponReceiveId?: number;
  @ApiPropertyOptional() @IsOptional() @IsString() remark?: string;
}

export class PayMallOrderDto {
  @ApiProperty({ enum: ['WECHAT', 'BALANCE'] }) @IsIn(['WECHAT', 'BALANCE']) method: 'WECHAT' | 'BALANCE';
}

export class CreateReviewDto {
  @ApiProperty({ minimum: 1 }) @Type(() => Number) @IsInt() @Min(1) orderItemId: number;
  @ApiProperty({ enum: [1, 2, 3, 4, 5] }) @Type(() => Number) @IsInt() @Min(1) @IsIn([1, 2, 3, 4, 5]) rating: number;
  @ApiPropertyOptional() @IsOptional() @IsString() content?: string;
  @ApiPropertyOptional({ type: [String] }) @IsOptional() @IsArray() @IsString({ each: true }) images?: string[];
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isAnonymous?: boolean;
}

export class RechargePackageDto {
  @ApiProperty() @IsString() @MaxLength(60) name: string;
  @ApiProperty({ minimum: 0.01 }) @Type(() => Number) @IsNumber() @Min(0.01) rechargeAmount: number;
  @ApiPropertyOptional({ minimum: 0 }) @Type(() => Number) @IsNumber() @Min(0) @IsOptional() bonusAmount?: number;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(20) tag?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(200) description?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(200) remark?: string;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isEnabled?: boolean;
  @ApiPropertyOptional({ minimum: 0 }) @Type(() => Number) @IsInt() @Min(0) @IsOptional() sort?: number;
  @ApiPropertyOptional({ type: [Number] }) @IsOptional() @IsArray() @ArrayUnique() @Type(() => Number) @IsInt({ each: true }) @Min(1, { each: true }) activityIds?: number[];
}

export class RechargePackageUpdateDto extends PartialType(RechargePackageDto) {}

export class RechargeActivityDto {
  @ApiProperty() @IsString() @MaxLength(60) name: string;
  @ApiPropertyOptional({ minimum: 0 }) @Type(() => Number) @IsNumber() @Min(0) @IsOptional() bonusAmount?: number;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(20) tag?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(200) description?: string;
  @ApiPropertyOptional({ format: 'date-time' }) @IsDateString() @IsOptional() startTime?: string;
  @ApiPropertyOptional({ format: 'date-time' }) @IsDateString() @IsOptional() endTime?: string;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() firstRechargeOnly?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(200) remark?: string;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isEnabled?: boolean;
  @ApiPropertyOptional({ minimum: 0 }) @Type(() => Number) @IsInt() @Min(0) @IsOptional() sort?: number;
}

export class RechargeActivityUpdateDto extends PartialType(RechargeActivityDto) {}

export class ReviewAuditDto {
  @ApiProperty({ enum: ['APPROVED', 'REJECTED', 'HIDDEN'] }) @IsIn(['APPROVED', 'REJECTED', 'HIDDEN']) status: 'APPROVED' | 'REJECTED' | 'HIDDEN';
}

export class ReviewReplyDto {
  @ApiProperty({ minLength: 1, maxLength: 1000 }) @IsString() @MinLength(1) @MaxLength(1000) content: string;
}

export class BalanceAdjustDto {
  @ApiProperty({ minimum: 1 }) @Type(() => Number) @IsInt() @Min(1) customerId: number;
  @ApiProperty() @Type(() => Number) @IsNumber() amount: number;
  @ApiProperty({ maxLength: 300 }) @IsString() @MaxLength(300) reason: string;
  @ApiProperty({ maxLength: 100 }) @IsString() @MaxLength(100) operationKey: string;
}
