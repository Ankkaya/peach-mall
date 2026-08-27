import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CouponCreateDto, CouponExchangeCodeCreateDto, RechargeActivityDto } from './mall.dto';

describe('mall DTO date contracts', () => {
  it('accepts ISO 8601 coupon timestamps without converting them to numbers', async () => {
    const input = {
      name: '新人券',
      code: 'WELCOME',
      type: 'CASH',
      thresholdAmount: 100,
      discountAmount: 10,
      claimStartTime: '2026-08-27T00:00:00.000Z',
      claimEndTime: '2026-09-27T00:00:00.000Z',
      startTime: '2026-08-27T00:00:00.000Z',
      endTime: '2026-10-27T00:00:00.000Z',
    };

    const dto = plainToInstance(CouponCreateDto, input);

    expect(await validate(dto)).toHaveLength(0);
    expect(dto.startTime).toBe(input.startTime);
    expect(dto.endTime).toBe(input.endTime);
  });

  it('rejects non-date strings for marketing timestamps', async () => {
    const coupon = plainToInstance(CouponCreateDto, {
      name: '新人券', code: 'WELCOME', type: 'CASH', thresholdAmount: 0,
      discountAmount: 10, startTime: 'tomorrow', endTime: 'later',
    });
    const exchangeCode = plainToInstance(CouponExchangeCodeCreateDto, {
      couponId: 1, count: 10, expiresAt: 'never',
    });
    const activity = plainToInstance(RechargeActivityDto, {
      name: '充值赠送', startTime: 'soon', endTime: 'eventually',
    });

    expect((await validate(coupon)).map(error => error.property)).toEqual(expect.arrayContaining(['startTime', 'endTime']));
    expect((await validate(exchangeCode)).map(error => error.property)).toContain('expiresAt');
    expect((await validate(activity)).map(error => error.property)).toEqual(expect.arrayContaining(['startTime', 'endTime']));
  });
});
