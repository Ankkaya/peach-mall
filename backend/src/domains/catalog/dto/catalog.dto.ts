import { PartialType } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsEmail,
  IsIn,
  IsInt,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';

export class QueryCatalogDto {
  @IsOptional() @IsString() keyword?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) pageSize?: number;
  @IsOptional() @Type(() => Boolean) @IsBoolean() isEnabled?: boolean;
}

export class CreateUnitDto {
  @IsString() @MinLength(1) name: string;
  @IsString() @MinLength(1) code: string;
  @IsOptional() @Type(() => Number) @IsInt() sort?: number;
}
export class UpdateUnitDto extends PartialType(CreateUnitDto) {}

export class CreateCategoryDto {
  @IsString() @MinLength(1) name: string;
  @IsString() @MinLength(1) code: string;
  @IsOptional() @IsString() subtitle?: string;
  @IsOptional() @IsString() remark?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) parentId?: number;
  @IsOptional() @Type(() => Number) @IsInt() sort?: number;
  @IsOptional() @IsBoolean() mallRecommend?: boolean;
  @IsOptional() @Type(() => Number) @IsInt() mallRecommendSort?: number;
  @IsOptional() @IsString() icon?: string;
  @IsOptional() @IsString() image?: string;
  @IsOptional() @IsBoolean() isEnabled?: boolean;
}
export class UpdateCategoryDto extends PartialType(CreateCategoryDto) {}

export class CreateBrandDto {
  @IsString() @MinLength(1) name: string;
  @IsOptional() @IsString() logo?: string;
  @IsOptional() @IsString() description?: string;
  @IsOptional() @Type(() => Number) @IsInt() sort?: number;
  @IsOptional() @IsBoolean() isEnabled?: boolean;
}
export class UpdateBrandDto extends PartialType(CreateBrandDto) {}

export class CreateWarehouseDto {
  @IsString() @MinLength(1) name: string;
  @IsString() @MinLength(1) code: string;
  @IsOptional() @IsString() address?: string;
  @IsOptional() @IsString() contact?: string;
  @IsOptional() @IsString() phone?: string;
  @IsOptional() @IsBoolean() isDefault?: boolean;
  @IsOptional() @IsBoolean() isEnabled?: boolean;
}
export class UpdateWarehouseDto extends PartialType(CreateWarehouseDto) {}

export class CreateSupplierDto {
  @IsString() @MinLength(1) name: string;
  @IsString() @MinLength(1) code: string;
  @IsOptional() @IsString() contact?: string;
  @IsOptional() @IsString() phone?: string;
  @IsOptional() @IsEmail() email?: string;
  @IsOptional() @IsString() address?: string;
  @IsOptional() @IsString() bankName?: string;
  @IsOptional() @IsString() bankAccount?: string;
  @IsOptional() @IsString() taxNo?: string;
  @IsOptional() @Type(() => Number) @IsNumber() @Min(0) creditLimit?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) period?: number;
  @IsOptional() @IsBoolean() isEnabled?: boolean;
  @IsOptional() @IsString() remark?: string;
}
export class UpdateSupplierDto extends PartialType(CreateSupplierDto) {}

export class CreateCustomerDto {
  @IsString() @MinLength(1) name: string;
  @IsString() @MinLength(1) code: string;
  @IsOptional() @IsIn(['INDIVIDUAL', 'COMPANY']) type?: 'INDIVIDUAL' | 'COMPANY';
  @IsOptional() @IsString() contact?: string;
  @IsOptional() @IsString() phone?: string;
  @IsOptional() @IsEmail() email?: string;
  @IsOptional() @IsString() address?: string;
  @IsOptional() @Type(() => Number) @IsNumber() @Min(0) creditLimit?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) period?: number;
  @IsOptional() @IsBoolean() isEnabled?: boolean;
  @IsOptional() @IsString() remark?: string;
}
export class UpdateCustomerDto extends PartialType(CreateCustomerDto) {}

export class CreateBannerDto {
  @IsString() @MinLength(1) title: string;
  @IsString() @MinLength(1) image: string;
  @IsOptional() @IsString() tag?: string;
  @IsOptional() @IsString() subtitle?: string;
  @IsOptional() @IsBoolean() jumpEnabled?: boolean;
  @IsOptional() @IsString() jumpPath?: string;
  @IsOptional() @Type(() => Number) @IsInt() sort?: number;
  @IsOptional() @IsString() remark?: string;
  @IsOptional() @IsBoolean() isEnabled?: boolean;
}
export class UpdateBannerDto extends PartialType(CreateBannerDto) {}

export class CreateHotSearchDto {
  @IsString() @MinLength(1) keyword: string;
  @IsOptional() @Type(() => Number) @IsInt() sort?: number;
  @IsOptional() @IsBoolean() isEnabled?: boolean;
}
export class UpdateHotSearchDto extends PartialType(CreateHotSearchDto) {}

export class CreateProductSkuDto {
  @IsString() @MinLength(1) skuCode: string;
  @IsObject() specs: Record<string, string>;
  @Type(() => Number) @IsNumber() @Min(0) costPrice: number;
  @Type(() => Number) @IsNumber() @Min(0) salePrice: number;
  @IsOptional() @Type(() => Number) @IsNumber() @Min(0) marketPrice?: number;
  @IsOptional() @IsString() image?: string;
  @IsOptional() @IsString() barcode?: string;
  @IsOptional() @Type(() => Number) @IsNumber() @Min(0) weight?: number;
  @IsOptional() @Type(() => Number) @IsNumber() @Min(0) volume?: number;
  @IsOptional() @IsBoolean() isDefault?: boolean;
  @IsOptional() @Type(() => Number) @IsInt() sort?: number;
}

export class CreateProductDto {
  @IsString() @MinLength(1) name: string;
  @IsString() @MinLength(1) spuCode: string;
  @Type(() => Number) @IsInt() @Min(1) categoryId: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) brandId?: number;
  @Type(() => Number) @IsInt() @Min(1) unitId: number;
  @IsOptional() @IsString() description?: string;
  @IsOptional() @IsString() detail?: string;
  @IsOptional() @IsString() mainImage?: string;
  @IsOptional() @IsArray() @IsString({ each: true }) images?: string[];
  @IsOptional() specTemplate?: any;
  @IsOptional() @IsBoolean() isEnabled?: boolean;
  @IsOptional() @IsBoolean() mallEnabled?: boolean;
  @IsArray() @ValidateNested({ each: true }) @Type(() => CreateProductSkuDto) skus: CreateProductSkuDto[];
}
export class UpdateProductDto extends PartialType(CreateProductDto) {}

export class QueryProductDto extends QueryCatalogDto {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) categoryId?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) brandId?: number;
  @IsOptional() @Type(() => Boolean) @IsBoolean() mallEnabled?: boolean;
}

export class UpdateProductMallDto {
  @IsOptional() @IsString() name?: string;
  @IsOptional() @IsString() description?: string;
  @IsOptional() @IsString() detail?: string;
  @IsOptional() @IsString() mainImage?: string;
  @IsOptional() @IsArray() @IsString({ each: true }) images?: string[];
  @IsOptional() @IsBoolean() isHot?: boolean;
  @IsOptional() @Type(() => Number) @IsInt() hotSort?: number;
  @IsOptional() @IsString() hotLabel?: string;
}
