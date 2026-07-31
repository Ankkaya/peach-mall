import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { PagedTimeRangeDto } from './paged-time-range.dto';

describe('PagedTimeRangeDto', () => {
  async function errors(input: Record<string, unknown>) {
    return validate(plainToInstance(PagedTimeRangeDto, input));
  }

  it.each([
    [{ page: 0 }, 'page'],
    [{ pageSize: 0 }, 'pageSize'],
    [{ pageSize: 101 }, 'pageSize'],
    [{ startTime: 'not-a-date' }, 'startTime'],
    [{ endTime: '2026-07-31' }, 'endTime'],
  ])('rejects invalid pagination or ISO timestamp %p', async (input, property) => {
    expect(await errors(input)).toEqual(expect.arrayContaining([
      expect.objectContaining({ property }),
    ]));
  });

  it('rejects reversed and over-31-day ranges', async () => {
    const reversed = await errors({
      startTime: '2026-07-31T01:00:00.000Z',
      endTime: '2026-07-31T00:00:00.000Z',
    });
    const tooWide = await errors({
      startTime: '2026-06-01T00:00:00.000Z',
      endTime: '2026-07-31T00:00:00.000Z',
    });

    expect(reversed.some((error) => error.property === 'timeRange')).toBe(true);
    expect(tooWide.some((error) => error.property === 'timeRange')).toBe(true);
  });

  it('defaults to page 1, page size 20 and the preceding 24 hours', async () => {
    const before = Date.now();
    const dto = plainToInstance(PagedTimeRangeDto, {});
    const after = Date.now();

    expect(await validate(dto)).toHaveLength(0);
    expect(dto.page).toBe(1);
    expect(dto.pageSize).toBe(20);
    expect(new Date(dto.endTime).getTime()).toBeGreaterThanOrEqual(before);
    expect(new Date(dto.endTime).getTime()).toBeLessThanOrEqual(after);
    expect(new Date(dto.endTime).getTime() - new Date(dto.startTime).getTime())
      .toBe(24 * 60 * 60 * 1000);
  });
});
