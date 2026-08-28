import { Body, Controller, Delete, Get, Param, ParseIntPipe, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { RequirePermissions } from '@/auth/decorators/permissions.decorator';
import { JwtAuthGuard } from '@/auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '@/auth/guards/permissions.guard';
import { CatalogService } from './catalog.service';
import {
  CreateBannerDto, CreateBrandDto, CreateCategoryDto, CreateCustomerDto,
  CreateHotSearchDto, CreateProductDto, CreateSupplierDto, CreateUnitDto,
  CreateWarehouseDto, QueryCatalogDto, QueryProductDto, UpdateBannerDto,
  UpdateBrandDto, UpdateCategoryDto, UpdateCustomerDto, UpdateHotSearchDto,
  UpdateProductDto, UpdateProductMallDto, UpdateSupplierDto, UpdateUnitDto,
  UpdateWarehouseDto,
} from './dto/catalog.dto';

@ApiTags('后台接口/商品与主数据')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller()
export class CatalogController {
  constructor(private readonly catalog: CatalogService) {}

  @Get('units') @RequirePermissions('unit:read') listUnits(@Query() q: QueryCatalogDto) { return this.catalog.listUnits(q); }
  @Post('units') @RequirePermissions('unit:create') createUnit(@Body() d: CreateUnitDto) { return this.catalog.createUnit(d); }
  @Patch('units/:id') @RequirePermissions('unit:update') updateUnit(@Param('id', ParseIntPipe) id: number, @Body() d: UpdateUnitDto) { return this.catalog.updateUnit(id, d); }
  @Delete('units/:id') @RequirePermissions('unit:delete') removeUnit(@Param('id', ParseIntPipe) id: number) { return this.catalog.removeUnit(id); }

  @Get('categories') @RequirePermissions('category:read') listCategories(@Query() q: QueryCatalogDto) { return this.catalog.listCategories(q); }
  @Post('categories') @RequirePermissions('category:create') createCategory(@Body() d: CreateCategoryDto) { return this.catalog.createCategory(d); }
  @Patch('categories/:id') @RequirePermissions('category:update') updateCategory(@Param('id', ParseIntPipe) id: number, @Body() d: UpdateCategoryDto) { return this.catalog.updateCategory(id, d); }
  @Delete('categories/:id') @RequirePermissions('category:delete') removeCategory(@Param('id', ParseIntPipe) id: number) { return this.catalog.removeCategory(id); }

  @Get('brands') @RequirePermissions('brand:read') listBrands(@Query() q: QueryCatalogDto) { return this.catalog.listBrands(q); }
  @Post('brands') @RequirePermissions('brand:create') createBrand(@Body() d: CreateBrandDto) { return this.catalog.createBrand(d); }
  @Patch('brands/:id') @RequirePermissions('brand:update') updateBrand(@Param('id', ParseIntPipe) id: number, @Body() d: UpdateBrandDto) { return this.catalog.updateBrand(id, d); }
  @Delete('brands/:id') @RequirePermissions('brand:delete') removeBrand(@Param('id', ParseIntPipe) id: number) { return this.catalog.removeBrand(id); }

  @Get('warehouses') @RequirePermissions('warehouse:read') listWarehouses(@Query() q: QueryCatalogDto) { return this.catalog.listWarehouses(q); }
  @Post('warehouses') @RequirePermissions('warehouse:create') createWarehouse(@Body() d: CreateWarehouseDto) { return this.catalog.createWarehouse(d); }
  @Patch('warehouses/:id') @RequirePermissions('warehouse:update') updateWarehouse(@Param('id', ParseIntPipe) id: number, @Body() d: UpdateWarehouseDto) { return this.catalog.updateWarehouse(id, d); }
  @Delete('warehouses/:id') @RequirePermissions('warehouse:delete') removeWarehouse(@Param('id', ParseIntPipe) id: number) { return this.catalog.removeWarehouse(id); }

  @Get('suppliers') @RequirePermissions('supplier:read') listSuppliers(@Query() q: QueryCatalogDto) { return this.catalog.listSuppliers(q); }
  @Post('suppliers') @RequirePermissions('supplier:create') createSupplier(@Body() d: CreateSupplierDto) { return this.catalog.createSupplier(d); }
  @Patch('suppliers/:id') @RequirePermissions('supplier:update') updateSupplier(@Param('id', ParseIntPipe) id: number, @Body() d: UpdateSupplierDto) { return this.catalog.updateSupplier(id, d); }
  @Delete('suppliers/:id') @RequirePermissions('supplier:delete') removeSupplier(@Param('id', ParseIntPipe) id: number) { return this.catalog.removeSupplier(id); }

  @Get('customers') @RequirePermissions('customer:read') listCustomers(@Query() q: QueryCatalogDto) { return this.catalog.listCustomers(q); }
  @Post('customers') @RequirePermissions('customer:create') createCustomer(@Body() d: CreateCustomerDto) { return this.catalog.createCustomer(d); }
  @Patch('customers/:id') @RequirePermissions('customer:update') updateCustomer(@Param('id', ParseIntPipe) id: number, @Body() d: UpdateCustomerDto) { return this.catalog.updateCustomer(id, d); }
  @Delete('customers/:id') @RequirePermissions('customer:delete') removeCustomer(@Param('id', ParseIntPipe) id: number) { return this.catalog.removeCustomer(id); }

  @Get('banners') @RequirePermissions('banner:read') listBanners(@Query() q: QueryCatalogDto) { return this.catalog.listBanners(q); }
  @Post('banners') @RequirePermissions('banner:create') createBanner(@Body() d: CreateBannerDto) { return this.catalog.createBanner(d); }
  @Patch('banners/:id') @RequirePermissions('banner:update') updateBanner(@Param('id', ParseIntPipe) id: number, @Body() d: UpdateBannerDto) { return this.catalog.updateBanner(id, d); }
  @Delete('banners/:id') @RequirePermissions('banner:delete') removeBanner(@Param('id', ParseIntPipe) id: number) { return this.catalog.removeBanner(id); }

  @Get('mall-hot-searches') @RequirePermissions('mall-hot-search:read') listHotSearches(@Query() q: QueryCatalogDto) { return this.catalog.listHotSearches(q); }
  @Post('mall-hot-searches') @RequirePermissions('mall-hot-search:create') createHotSearch(@Body() d: CreateHotSearchDto) { return this.catalog.createHotSearch(d); }
  @Patch('mall-hot-searches/:id') @RequirePermissions('mall-hot-search:update') updateHotSearch(@Param('id', ParseIntPipe) id: number, @Body() d: UpdateHotSearchDto) { return this.catalog.updateHotSearch(id, d); }
  @Delete('mall-hot-searches/:id') @RequirePermissions('mall-hot-search:delete') removeHotSearch(@Param('id', ParseIntPipe) id: number) { return this.catalog.removeHotSearch(id); }

  @Get('erp-products') @RequirePermissions('erp-product:read') listErpProducts(@Query() q: QueryProductDto) { return this.catalog.listErpProducts(q); }
  @Post('erp-products') @RequirePermissions('erp-product:create') createErpProduct(@Body() d: CreateProductDto) { return this.catalog.createErpProduct(d); }
  @Patch('erp-products/:id') @RequirePermissions('erp-product:update') updateErpProduct(@Param('id', ParseIntPipe) id: number, @Body() d: UpdateProductDto) { return this.catalog.updateErpProduct(id, d); }
  @Delete('erp-products/:id') @RequirePermissions('erp-product:delete') removeErpProduct(@Param('id', ParseIntPipe) id: number) { return this.catalog.removeErpProduct(id); }

  @Get('mall-products') @RequirePermissions('mall-product:read') listMallProducts(@Query() q: QueryProductDto) { return this.catalog.listMallProducts(q); }
  @Get('mall-product-candidates') @RequirePermissions('mall-product:create') listMallProductCandidates(@Query() q: QueryProductDto) { return this.catalog.listMallProductCandidates(q); }
  @Post('mall-products') @RequirePermissions('mall-product:create') createMallProduct(@Body() d: CreateProductDto) { return this.catalog.createMallProduct(d); }
  @Post('mall-products/:id/publish') @RequirePermissions('mall-product:create') publishMallProduct(@Param('id', ParseIntPipe) id: number, @Body() d: UpdateProductMallDto) { return this.catalog.publishMallProduct(id, d); }
  @Patch('mall-products/:id') @RequirePermissions('mall-product:update') updateMallProduct(@Param('id', ParseIntPipe) id: number, @Body() d: UpdateProductMallDto) { return this.catalog.updateMallProduct(id, d); }
  @Delete('mall-products/:id') @RequirePermissions('mall-product:delete') unpublishMallProduct(@Param('id', ParseIntPipe) id: number) { return this.catalog.unpublishMallProduct(id); }

  @Get('products') @RequirePermissions('product:read') listProducts(@Query() q: QueryProductDto) { return this.catalog.listProducts(q); }
  @Get('products/:id') @RequirePermissions('product:read') getProduct(@Param('id', ParseIntPipe) id: number) { return this.catalog.getProduct(id); }
  @Post('products') @RequirePermissions('product:create') createProduct(@Body() d: CreateProductDto) { return this.catalog.createProduct(d); }
  @Patch('products/:id') @RequirePermissions('product:update') updateProduct(@Param('id', ParseIntPipe) id: number, @Body() d: UpdateProductDto) { return this.catalog.updateProduct(id, d); }
  @Patch('products/:id/mall') @RequirePermissions('product:update') updateProductMall(@Param('id', ParseIntPipe) id: number, @Body() d: UpdateProductMallDto) { return this.catalog.updateProductMall(id, d); }
  @Delete('products/:id') @RequirePermissions('product:delete') removeProduct(@Param('id', ParseIntPipe) id: number) { return this.catalog.removeProduct(id); }
}
