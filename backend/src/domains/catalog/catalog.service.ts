import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { TenantPrismaService } from '@/infrastructure/prisma/tenant-prisma.service';
import {
  CreateBannerDto, CreateBrandDto, CreateCategoryDto, CreateCustomerDto,
  CreateHotSearchDto, CreateProductDto, CreateSupplierDto, CreateUnitDto,
  CreateWarehouseDto, QueryCatalogDto, QueryProductDto, UpdateBannerDto,
  UpdateBrandDto, UpdateCategoryDto, UpdateCustomerDto, UpdateHotSearchDto,
  UpdateProductDto, UpdateProductMallDto, UpdateSupplierDto, UpdateUnitDto,
  UpdateWarehouseDto,
} from './dto/catalog.dto';

// Prisma extensions expose model delegates through generated generic types that
// cannot form one useful structural union. All arguments still pass through the
// tenant-scoped extension before reaching the database.
type CrudDelegate = any;

@Injectable()
export class CatalogService {
  constructor(private readonly prisma: TenantPrismaService) {}

  listUnits(q: QueryCatalogDto) { return this.list(this.prisma.unit, q, ['name', 'code']); }
  createUnit(dto: CreateUnitDto) { return this.create(this.prisma.unit, dto, [['code', dto.code], ['name', dto.name]]); }
  updateUnit(id: number, dto: UpdateUnitDto) { return this.update(this.prisma.unit, id, dto); }
  removeUnit(id: number) { return this.remove(this.prisma.unit, id); }

  listBrands(q: QueryCatalogDto) { return this.list(this.prisma.brand, q, ['name']); }
  createBrand(dto: CreateBrandDto) { return this.create(this.prisma.brand, dto, [['name', dto.name]]); }
  updateBrand(id: number, dto: UpdateBrandDto) { return this.update(this.prisma.brand, id, dto); }
  removeBrand(id: number) { return this.remove(this.prisma.brand, id); }

  listWarehouses(q: QueryCatalogDto) { return this.list(this.prisma.warehouse, q, ['name', 'code']); }
  createWarehouse(dto: CreateWarehouseDto) { return this.create(this.prisma.warehouse, dto, [['code', dto.code]]); }
  updateWarehouse(id: number, dto: UpdateWarehouseDto) { return this.update(this.prisma.warehouse, id, dto); }
  removeWarehouse(id: number) { return this.remove(this.prisma.warehouse, id); }

  listSuppliers(q: QueryCatalogDto) { return this.list(this.prisma.supplier, q, ['name', 'code', 'contact', 'phone']); }
  createSupplier(dto: CreateSupplierDto) { return this.create(this.prisma.supplier, dto, [['code', dto.code]]); }
  updateSupplier(id: number, dto: UpdateSupplierDto) { return this.update(this.prisma.supplier, id, dto); }
  removeSupplier(id: number) { return this.remove(this.prisma.supplier, id); }

  listCustomers(q: QueryCatalogDto) { return this.list(this.prisma.customer, q, ['name', 'code', 'contact', 'phone']); }
  createCustomer(dto: CreateCustomerDto) { return this.create(this.prisma.customer, dto, [['code', dto.code], ['phone', dto.phone]]); }
  updateCustomer(id: number, dto: UpdateCustomerDto) { return this.update(this.prisma.customer, id, dto); }
  removeCustomer(id: number) { return this.remove(this.prisma.customer, id); }

  listBanners(q: QueryCatalogDto) { return this.list(this.prisma.banner, q, ['title']); }
  createBanner(dto: CreateBannerDto) { return this.create(this.prisma.banner, dto); }
  updateBanner(id: number, dto: UpdateBannerDto) { return this.update(this.prisma.banner, id, dto); }
  removeBanner(id: number) { return this.remove(this.prisma.banner, id); }

  listHotSearches(q: QueryCatalogDto) { return this.list(this.prisma.mallHotSearchKeyword, q, ['keyword']); }
  createHotSearch(dto: CreateHotSearchDto) { return this.create(this.prisma.mallHotSearchKeyword, dto, [['keyword', dto.keyword]]); }
  updateHotSearch(id: number, dto: UpdateHotSearchDto) { return this.update(this.prisma.mallHotSearchKeyword, id, dto); }
  removeHotSearch(id: number) { return this.remove(this.prisma.mallHotSearchKeyword, id); }

  async listCategories(q: QueryCatalogDto) {
    const result = await this.list(this.prisma.category, q, ['name', 'code'], { parentId: null });
    const roots = await this.prisma.category.findMany({
      where: this.prisma.withTenantWhere({ deletedAt: null, parentId: null }),
      include: { children: { where: this.prisma.withTenantWhere({ deletedAt: null }), orderBy: [{ sort: 'asc' }, { id: 'asc' }] } },
      orderBy: [{ sort: 'asc' }, { id: 'asc' }],
    });
    return { ...result, list: roots };
  }

  async createCategory(dto: CreateCategoryDto) {
    const level = dto.parentId ? (await this.requireRecord(this.prisma.category, dto.parentId)).level + 1 : 1;
    return this.create(this.prisma.category, { ...dto, level }, [['code', dto.code]]);
  }

  async updateCategory(id: number, dto: UpdateCategoryDto) {
    if (dto.parentId === id) throw new ConflictException('分类不能以自身为父分类');
    const level = dto.parentId ? (await this.requireRecord(this.prisma.category, dto.parentId)).level + 1 : undefined;
    return this.update(this.prisma.category, id, { ...dto, ...(level ? { level } : {}) });
  }
  removeCategory(id: number) { return this.remove(this.prisma.category, id); }

  async listProducts(q: QueryProductDto) {
    const page = q.page ?? 1;
    const pageSize = Math.min(q.pageSize ?? 20, 100);
    const where: any = this.prisma.withTenantWhere({ deletedAt: null });
    if (q.keyword) where.OR = ['name', 'spuCode'].map((field) => ({ [field]: { contains: q.keyword!.trim(), mode: 'insensitive' } }));
    if (q.categoryId) where.categoryId = q.categoryId;
    if (q.brandId) where.brandId = q.brandId;
    if (q.isEnabled !== undefined) where.isEnabled = q.isEnabled;
    if (q.mallEnabled !== undefined) where.mallEnabled = q.mallEnabled;
    const [list, total] = await Promise.all([
      this.prisma.product.findMany({ where, include: { category: true, brand: true, unit: true, skus: { where: this.prisma.withTenantWhere({ deletedAt: null }) }, mallInfo: true, mallStat: true }, orderBy: { id: 'desc' }, skip: (page - 1) * pageSize, take: pageSize }),
      this.prisma.product.count({ where }),
    ]);
    return { list, total, page, pageSize };
  }

  async getProduct(id: number) {
    const record = await this.prisma.product.findFirst({
      where: this.prisma.withTenantWhere({ id, deletedAt: null }),
      include: { category: true, brand: true, unit: true, skus: { where: this.prisma.withTenantWhere({ deletedAt: null }), include: { mallInfo: true } }, mallInfo: true, mallStat: true },
    });
    if (!record) throw new NotFoundException('商品不存在');
    return record;
  }

  listErpProducts(q: QueryProductDto) {
    return this.listProducts(q);
  }

  createErpProduct(dto: CreateProductDto) {
    return this.createProduct({ ...dto, mallEnabled: dto.mallEnabled ?? false });
  }

  updateErpProduct(id: number, dto: UpdateProductDto) {
    return this.updateProduct(id, dto);
  }

  removeErpProduct(id: number) {
    return this.removeProduct(id);
  }

  listMallProducts(q: QueryProductDto) {
    return this.listProducts({ ...q, mallEnabled: true });
  }

  listMallProductCandidates(q: QueryProductDto) {
    return this.listProducts({ ...q, mallEnabled: false });
  }

  async createMallProduct(dto: CreateProductDto) {
    const product = await this.createProduct({ ...dto, mallEnabled: true });
    return this.updateProductMall(product.id, {
      name: dto.name,
      description: dto.description,
      detail: dto.detail,
      mainImage: dto.mainImage,
      images: dto.images,
    });
  }

  async updateMallProduct(id: number, dto: UpdateProductMallDto) {
    return this.updateProductMall(id, dto);
  }

  async publishMallProduct(id: number, dto: UpdateProductMallDto) {
    await this.getProduct(id);
    await this.prisma.product.update({
      where: this.prisma.withTenantWhere({ id }),
      data: { mallEnabled: true },
    });
    return this.updateProductMall(id, dto);
  }

  async unpublishMallProduct(id: number) {
    await this.getProduct(id);
    await this.prisma.product.update({
      where: this.prisma.withTenantWhere({ id }),
      data: { mallEnabled: false },
    });
    return { id };
  }

  async createProduct(dto: CreateProductDto) {
    await this.assertProductCodesAvailable(dto.spuCode, dto.skus.map((sku) => sku.skuCode));
    return this.prisma.runInTransaction(async (tx) => {
      const product = await tx.product.create({
        data: this.prisma.withTenantData({
          name: dto.name.trim(),
          spuCode: dto.spuCode.trim(),
          categoryId: dto.categoryId,
          brandId: dto.brandId,
          unitId: dto.unitId,
          description: dto.description?.trim(),
          detail: dto.detail,
          mainImage: dto.mainImage,
          images: dto.images ?? [],
          specTemplate: dto.specTemplate,
          isEnabled: dto.isEnabled ?? true,
          mallEnabled: dto.mallEnabled ?? false,
          skus: { create: dto.skus },
          mallStat: { create: {} },
        }) as any,
      });
      return product;
    }).then((product) => this.getProduct(product.id));
  }

  async updateProduct(id: number, dto: UpdateProductDto) {
    await this.getProduct(id);
    const { skus, ...data } = dto;
    await this.prisma.product.update({
      where: this.prisma.withTenantWhere({ id }),
      data: this.productData(data) as any,
    });
    if (skus) {
      await this.assertProductCodesAvailable(undefined, skus.map((sku) => sku.skuCode), id);
      await this.prisma.runInTransaction(async (tx) => {
        await tx.productSku.updateMany({ where: this.prisma.withTenantWhere({ productId: id, deletedAt: null }), data: { deletedAt: new Date(), status: 'DELETED' } });
        await tx.productSku.createMany({ data: skus.map((sku) => this.prisma.withTenantData({ ...sku, productId: id })) });
      });
    }
    return this.getProduct(id);
  }

  async updateProductMall(id: number, dto: UpdateProductMallDto) {
    await this.getProduct(id);
    await this.prisma.productMallInfo.upsert({
      where: this.prisma.withTenantWhere({ tenantId_productId: { tenantId: this.prisma.requireTenantId(), productId: id } }),
      create: this.prisma.withTenantData({ productId: id, ...dto }), update: dto,
    });
    return this.getProduct(id);
  }

  async removeProduct(id: number) {
    await this.getProduct(id);
    await this.prisma.runInTransaction(async (tx) => {
      await tx.product.update({ where: this.prisma.withTenantWhere({ id }), data: { deletedAt: new Date(), isEnabled: false, mallEnabled: false } });
      await tx.productSku.updateMany({ where: this.prisma.withTenantWhere({ productId: id }), data: { deletedAt: new Date(), status: 'DELETED' } });
    });
    return { id };
  }

  private productData(dto: Partial<CreateProductDto>) {
    const { skus: _skus, ...data } = dto;
    return data;
  }

  private async assertProductCodesAvailable(spuCode?: string, skuCodes: string[] = [], productId?: number) {
    if (new Set(skuCodes).size !== skuCodes.length) throw new ConflictException('SKU 编码不能重复');
    if (spuCode && await this.prisma.product.findFirst({ where: this.prisma.withTenantWhere({ spuCode, deletedAt: null, ...(productId ? { NOT: { id: productId } } : {}) }) })) throw new ConflictException('SPU 编码已存在');
    if (skuCodes.length && await this.prisma.productSku.findFirst({ where: this.prisma.withTenantWhere({ skuCode: { in: skuCodes }, deletedAt: null, ...(productId ? { productId: { not: productId } } : {}) }) })) throw new ConflictException('SKU 编码已存在');
  }

  private async list(delegate: CrudDelegate, q: QueryCatalogDto, searchFields: string[], extraWhere: Record<string, unknown> = {}) {
    const page = q.page ?? 1;
    const pageSize = Math.min(q.pageSize ?? 20, 100);
    const where: any = this.prisma.withTenantWhere({ deletedAt: null, ...extraWhere });
    if (q.keyword) where.OR = searchFields.map((field) => ({ [field]: { contains: q.keyword!.trim(), mode: 'insensitive' } }));
    if (q.isEnabled !== undefined) where.isEnabled = q.isEnabled;
    const [list, total] = await Promise.all([delegate.findMany({ where, orderBy: { id: 'asc' }, skip: (page - 1) * pageSize, take: pageSize }), delegate.count({ where })]);
    return { list, total, page, pageSize };
  }

  private async create(delegate: CrudDelegate, dto: object, unique: Array<[string, unknown]> = []) {
    for (const [field, value] of unique) if (value && await delegate.findFirst({ where: this.prisma.withTenantWhere({ [field]: typeof value === 'string' ? value.trim() : value, deletedAt: null }) })) throw new ConflictException(`${field} 已存在`);
    return delegate.create({ data: this.prisma.withTenantData(this.normalize(dto)) });
  }

  private async update(delegate: CrudDelegate, id: number, dto: object) {
    await this.requireRecord(delegate, id);
    return delegate.update({ where: this.prisma.withTenantWhere({ id }), data: this.normalize(dto) });
  }

  private async remove(delegate: CrudDelegate, id: number) {
    await this.requireRecord(delegate, id);
    await delegate.update({ where: this.prisma.withTenantWhere({ id }), data: { deletedAt: new Date() } });
    return { id };
  }

  private async requireRecord(delegate: CrudDelegate, id: number) {
    const record = await delegate.findFirst({ where: this.prisma.withTenantWhere({ id, deletedAt: null }) });
    if (!record) throw new NotFoundException('数据不存在');
    return record;
  }

  private normalize<T extends object>(dto: T): T {
    return Object.fromEntries(Object.entries(dto).map(([key, value]) => [key, typeof value === 'string' ? value.trim() : value]).filter(([, value]) => value !== undefined)) as T;
  }
}
