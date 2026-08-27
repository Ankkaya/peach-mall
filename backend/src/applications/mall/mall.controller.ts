import { Body, Controller, Delete, Get, Param, ParseIntPipe, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { CustomerTokenGuard } from './customer-token.guard';
import { MallService } from './mall.service';
import { AddressDto, CartItemDto, CheckoutDto, CouponExchangeDto, CouponUseDto, CreateReviewDto, CustomerLoginDto, CustomerRefreshDto, CustomerWechatLoginDto, PayMallOrderDto, RechargeDto } from './mall.dto';
import { MallCreatedResponse, MallOkResponse, MallResponses } from './mall-response.schemas';

@Controller('mall')
export class MallController {
  constructor(private readonly service: MallService) {}
  @MallOkResponse(MallResponses.products) @Get('products') products(@Query('keyword') keyword?: string) { return this.service.products(keyword); }
  @MallOkResponse(MallResponses.product) @Get('products/:id') product(@Param('id', ParseIntPipe) id: number) { return this.service.product(id); }
  @MallOkResponse(MallResponses.categories) @Get('categories') categories() { return this.service.categories(); }
  @MallOkResponse(MallResponses.banners) @Get('banners') banners() { return this.service.banners(); }
  @MallOkResponse(MallResponses.hotSearches) @Get('hot-searches') hotSearches() { return this.service.hotSearches(); }
  @MallCreatedResponse(MallResponses.tokens) @Post('auth/login') login(@Body() dto: CustomerLoginDto) { return this.service.login(dto); }
  @MallCreatedResponse(MallResponses.tokens) @Post('auth/wechat') wechatLogin(@Body() dto: CustomerWechatLoginDto) { return this.service.wechatLogin(dto); }
  @MallCreatedResponse(MallResponses.tokens) @Post('auth/refresh') refresh(@Body() dto: CustomerRefreshDto) { return this.service.refresh(dto.refreshToken); }
  @MallOkResponse(MallResponses.addresses) @UseGuards(CustomerTokenGuard) @Get('addresses') addresses(@Req() r: any) { return this.service.addresses(r.customer.id); }
  @MallCreatedResponse(MallResponses.address) @UseGuards(CustomerTokenGuard) @Post('addresses') addAddress(@Req() r: any, @Body() dto: AddressDto) { return this.service.addAddress(r.customer.id, dto); }
  @MallOkResponse(MallResponses.address) @UseGuards(CustomerTokenGuard) @Patch('addresses/:id') updateAddress(@Req() r: any, @Param('id', ParseIntPipe) id: number, @Body() dto: AddressDto) { return this.service.updateAddress(r.customer.id, id, dto); }
  @MallOkResponse(MallResponses.mutationCount) @UseGuards(CustomerTokenGuard) @Delete('addresses/:id') deleteAddress(@Req() r: any, @Param('id', ParseIntPipe) id: number) { return this.service.deleteAddress(r.customer.id, id); }
  @MallOkResponse(MallResponses.carts) @UseGuards(CustomerTokenGuard) @Get('cart') carts(@Req() r: any) { return this.service.carts(r.customer.id); }
  @MallCreatedResponse(MallResponses.cart) @UseGuards(CustomerTokenGuard) @Post('cart') cart(@Req() r: any, @Body() dto: CartItemDto) { return this.service.upsertCart(r.customer.id, dto); }
  @MallOkResponse(MallResponses.mutationCount) @UseGuards(CustomerTokenGuard) @Delete('cart/:skuId') deleteCart(@Req() r: any, @Param('skuId', ParseIntPipe) id: number) { return this.service.deleteCart(r.customer.id, id); }
  @MallOkResponse(MallResponses.favorites) @UseGuards(CustomerTokenGuard) @Get('favorites') favorites(@Req() r: any) { return this.service.favorites(r.customer.id); }
  @MallCreatedResponse(MallResponses.favoriteToggle) @UseGuards(CustomerTokenGuard) @Post('favorites/:productId/toggle') favorite(@Req() r: any, @Param('productId', ParseIntPipe) id: number) { return this.service.toggleFavorite(r.customer.id, id); }
  @MallCreatedResponse(MallResponses.history) @UseGuards(CustomerTokenGuard) @Post('history/:productId') browse(@Req() r: any, @Param('productId', ParseIntPipe) id: number) { return this.service.browse(r.customer.id, id); }
  @MallOkResponse(MallResponses.histories) @UseGuards(CustomerTokenGuard) @Get('history') history(@Req() r: any) { return this.service.history(r.customer.id); }
  @MallOkResponse(MallResponses.orders) @UseGuards(CustomerTokenGuard) @Get('orders') orders(@Req() r: any) { return this.service.orders(r.customer.id); }
  @MallOkResponse(MallResponses.order) @UseGuards(CustomerTokenGuard) @Get('orders/:id') order(@Req() r: any, @Param('id', ParseIntPipe) id: number) { return this.service.order(r.customer.id, id); }
  @MallCreatedResponse(MallResponses.paymentResult) @UseGuards(CustomerTokenGuard) @Post('orders/:id/pay') payOrder(@Req() r: any, @Param('id', ParseIntPipe) id: number, @Body() dto: PayMallOrderDto) { return this.service.payOrder(r.customer.id, id, dto); }
  @MallCreatedResponse(MallResponses.idStatus) @UseGuards(CustomerTokenGuard) @Post('orders/:id/cancel') cancelOrder(@Req() r: any, @Param('id', ParseIntPipe) id: number) { return this.service.cancelMallOrder(r.customer.id, id); }
  @MallCreatedResponse(MallResponses.order) @UseGuards(CustomerTokenGuard) @Post('orders/:id/receive') receiveOrder(@Req() r: any, @Param('id', ParseIntPipe) id: number) { return this.service.receiveMallOrder(r.customer.id, id); }
  @MallCreatedResponse(MallResponses.order) @UseGuards(CustomerTokenGuard) @Post('checkout') checkout(@Req() r: any, @Body() dto: CheckoutDto) { return this.service.checkout(r.customer.id, dto); }
  @MallOkResponse(MallResponses.coupons) @Get('coupons') coupons() { return this.service.coupons(); }
  @MallCreatedResponse(MallResponses.couponReceive) @UseGuards(CustomerTokenGuard) @Post('coupons/:couponId/claim') claim(@Req() r: any, @Param('couponId', ParseIntPipe) id: number) { return this.service.claimCoupon(r.customer.id, id); }
  @MallOkResponse(MallResponses.couponReceives) @UseGuards(CustomerTokenGuard) @Get('coupon-receives') receives(@Req() r: any) { return this.service.receives(r.customer.id); }
  @MallCreatedResponse(MallResponses.couponReceive) @UseGuards(CustomerTokenGuard) @Post('coupons/exchange') exchange(@Req() r: any, @Body() dto: CouponExchangeDto) { return this.service.exchangeCoupon(r.customer.id, dto); }
  @MallCreatedResponse(MallResponses.idStatus) @UseGuards(CustomerTokenGuard) @Post('coupon-receives/use') use(@Req() r: any, @Body() dto: CouponUseDto) { return this.service.useCoupon(r.customer.id, dto); }
  @MallCreatedResponse(MallResponses.idStatus) @UseGuards(CustomerTokenGuard) @Post('coupon-receives/:receiveId/return') return(@Req() r: any, @Param('receiveId', ParseIntPipe) receiveId: number) { return this.service.returnCoupon(r.customer.id, receiveId); }
  @MallOkResponse(MallResponses.reviews) @UseGuards(CustomerTokenGuard) @Get('reviews') reviews(@Req() r: any) { return this.service.reviews(r.customer.id); }
  @MallCreatedResponse(MallResponses.review) @UseGuards(CustomerTokenGuard) @Post('reviews') review(@Req() r: any, @Body() dto: CreateReviewDto) { return this.service.createReview(r.customer.id, dto); }
  @MallOkResponse(MallResponses.balanceAccount) @UseGuards(CustomerTokenGuard) @Get('balance') balance(@Req() r: any) { return this.service.balance(r.customer.id); }
  @MallOkResponse(MallResponses.balanceLogs) @UseGuards(CustomerTokenGuard) @Get('balance/logs') balanceLogs(@Req() r: any) { return this.service.balanceLogs(r.customer.id); }
  @MallOkResponse(MallResponses.rechargeOptions) @UseGuards(CustomerTokenGuard) @Get('balance/recharge-options') rechargeOptions(@Req() r: any) { return this.service.rechargeOptions(r.customer.id); }
  @MallCreatedResponse(MallResponses.rechargeOrder) @UseGuards(CustomerTokenGuard) @Post('balance/recharge') recharge(@Req() r: any, @Body() dto: RechargeDto) { return this.service.recharge(r.customer.id, dto); }
}
